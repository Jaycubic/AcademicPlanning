// Code/src/components/FaceDetectionCamera.jsx
//
// AI-powered face detection camera component using Google MediaPipe Face Detector.
// Runs entirely in the browser via WASM — zero server-side compute.
//
// WASM runtime + model are served from THIS app's own /public directory
// (see setup instructions at the bottom of this file / README) rather than
// from jsDelivr + storage.googleapis.com. This removes two external
// dependencies from the capture flow and avoids relying on CDN uptime for
// a required step of student enrollment.
//
// Features:
//   • Selfie camera by default, with flip button
//   • Real-time face detection overlay (bounding box + keypoints)
//   • Auto-capture mode (ON by default) with stability + centering checks
//   • Countdown animation before auto-capture
//   • Manual capture mode toggle
//   • Post-capture preview with Retake / Use Photo
//   • GPU delegate with automatic CPU fallback if GPU init fails

import { useState, useEffect, useRef, useCallback } from 'react';
import {
    Box, Flex, HStack, VStack, Text, Button, IconButton,
    Spinner, Switch, Badge, Icon,
} from '@chakra-ui/react';
import {
    CameraIcon, ArrowPathIcon, XMarkIcon,
    SparklesIcon, CheckIcon,
} from '@heroicons/react/24/outline';

// ─── Locally-hosted asset paths ─────────────────────────────────────────────
// These are served from this app's own /public folder — NOT a CDN.
// See "SERVER SETUP" notes at the bottom of this file for how these
// files get there.
const MEDIAPIPE_WASM_BASE = '/mediapipe/wasm';
const MODEL_URL = '/mediapipe/models/blaze_face_short_range.tflite';

// Face quality thresholds
const MIN_FACE_RATIO = 0.12;     // Face must be at least 12% of frame width
const MAX_FACE_RATIO = 0.70;     // Face must not exceed 70% of frame width
const CENTER_TOLERANCE = 0.25;   // Face center must be within 25% of frame center
const STABILITY_DURATION = 1500; // 1.5s stable detection before countdown starts
const COUNTDOWN_DURATION = 3000; // 3s visible countdown
const MIN_CONFIDENCE = 0.65;     // Minimum detection confidence

// ─── Module-level singleton: FaceDetector preload ───────────────────────────
// The heavy work (import WASM, load model, create detector) is done ONCE and
// cached in a module-level promise. Calling preloadFaceDetector() multiple
// times just returns the same promise — no duplicate work.
//
// Usage:
//   - PhotoUpload.jsx calls preloadFaceDetector() on page mount (background)
//   - FaceDetectionCamera awaits the same promise on its own mount (instant
//     if preload already finished, otherwise just joins the in-flight load)
let _detectorPromise = null;

async function _initDetector() {
    // Step 1: Import the MediaPipe Tasks Vision module
    console.log('[FaceDetector] Step 1/3: Importing @mediapipe/tasks-vision...');
    let FaceDetector, FilesetResolver;
    try {
        const module = await import('@mediapipe/tasks-vision');
        FaceDetector = module.FaceDetector;
        FilesetResolver = module.FilesetResolver;
        console.log('[FaceDetector] ✓ Module imported successfully.');
    } catch (importErr) {
        console.error('[FaceDetector] ✗ FAILED to import @mediapipe/tasks-vision');
        console.error('[FaceDetector]   Run: npm install @mediapipe/tasks-vision (pinned version)');
        console.error('[FaceDetector]   Error:', importErr.name, '—', importErr.message);
        throw importErr;
    }

    // Step 2: Load the WASM runtime from our own /public/mediapipe/wasm
    console.log('[FaceDetector] Step 2/3: Loading WASM runtime from:', MEDIAPIPE_WASM_BASE);
    let vision;
    try {
        vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE);
        console.log('[FaceDetector] ✓ WASM runtime loaded successfully.');
    } catch (wasmErr) {
        console.error('[FaceDetector] ✗ FAILED to load WASM runtime');
        console.error('[FaceDetector]   Expected path:', MEDIAPIPE_WASM_BASE);
        console.error('[FaceDetector]   Check that the wasm files were copied into public/mediapipe/wasm/');
        console.error('[FaceDetector]   (see setup notes at bottom of FaceDetectionCamera.jsx)');
        console.error('[FaceDetector]   Error:', wasmErr.name, '—', wasmErr.message);
        throw wasmErr;
    }

    // Step 3: Create the FaceDetector — try GPU first, fall back to CPU
    console.log('[FaceDetector] Step 3/3: Loading BlazeFace model from:', MODEL_URL);
    let detector;
    try {
        detector = await FaceDetector.createFromOptions(vision, {
            baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
            runningMode: 'VIDEO',
            minDetectionConfidence: MIN_CONFIDENCE,
        });
        console.log('[FaceDetector] ✓ FaceDetector created (GPU delegate, VIDEO mode).');
    } catch (gpuErr) {
        console.warn('[FaceDetector] GPU delegate failed, retrying with CPU delegate...');
        console.warn('[FaceDetector]   GPU error was:', gpuErr.name, '—', gpuErr.message);
        try {
            detector = await FaceDetector.createFromOptions(vision, {
                baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
                runningMode: 'VIDEO',
                minDetectionConfidence: MIN_CONFIDENCE,
            });
            console.log('[FaceDetector] ✓ FaceDetector created (CPU delegate fallback, VIDEO mode).');
        } catch (cpuErr) {
            console.error('[FaceDetector] ✗ FAILED on both GPU and CPU delegates');
            console.error('[FaceDetector]   Model path:', MODEL_URL);
            console.error('[FaceDetector]   CPU error:', cpuErr.name, '—', cpuErr.message);
            throw cpuErr;
        }
    }

    console.log('[FaceDetector] ✓ Preload complete — detector is ready.');
    return detector;
}

/**
 * Eagerly start loading the FaceDetector in the background.
 * Call this as early as possible (e.g. when PhotoUpload page mounts)
 * so the model is warm by the time the user opens the AI camera.
 *
 * Safe to call multiple times — only the first call does work.
 * Returns a promise that resolves with the FaceDetector instance.
 */
export function preloadFaceDetector() {
    if (!_detectorPromise) {
        console.log('[FaceDetector] Preload triggered — starting background load...');
        _detectorPromise = _initDetector().catch((err) => {
            // Clear the cache so a retry is possible on next call
            _detectorPromise = null;
            throw err;
        });
    }
    return _detectorPromise;
}

/**
 * FaceDetectionCamera — self-contained camera with AI face detection.
 *
 * @param {function} onCapture  — called with (File) when a photo is captured
 * @param {function} onClose    — called when user closes the camera
 * @param {string}   studentId  — used in the captured file name
 */
export default function FaceDetectionCamera({ onCapture, onClose, studentId = 'photo' }) {
    // ── Refs ────────────────────────────────────────────────────────────────
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const captureCanvasRef = useRef(null);
    const animFrameRef = useRef(null);
    const detectorRef = useRef(null);
    const streamRef = useRef(null);
    const stableStartRef = useRef(null);
    const countdownStartRef = useRef(null);

    // ── State ───────────────────────────────────────────────────────────────
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState(null);
    const [facingMode, setFacingMode] = useState('user'); // 'user' = selfie
    const [autoCapture, setAutoCapture] = useState(true);
    const [faceStatus, setFaceStatus] = useState('searching'); // 'searching' | 'adjusting' | 'ready' | 'countdown'
    const [countdownValue, setCountdownValue] = useState(3);
    const [capturedBlob, setCapturedBlob] = useState(null);
    const [capturedUrl, setCapturedUrl] = useState(null);

    // ── Attach pre-loaded FaceDetector ───────────────────────────────────────
    // If preloadFaceDetector() was called earlier (e.g. on PhotoUpload mount),
    // the detector is already resolved and this is near-instant.
    useEffect(() => {
        let cancelled = false;

        const attach = async () => {
            try {
                setIsLoading(true);
                setLoadError(null);
                const detector = await preloadFaceDetector();
                if (!cancelled) {
                    detectorRef.current = detector;
                    setIsLoading(false);
                    console.log('[FaceDetector] ✓ Detector attached to camera component.');
                }
            } catch (err) {
                console.error('[FaceDetector] ═══ INIT FAILED — falling back to manual capture ═══');
                console.error('[FaceDetector] Full error object:', err);
                if (!cancelled) {
                    setLoadError(`Failed to load AI face detection. You can still capture manually. (${err.name}: ${err.message})`);
                    setIsLoading(false);
                    setAutoCapture(false);
                }
            }
        };

        attach();

        return () => {
            cancelled = true;
            // Don't close the detector — it's a shared singleton.
            // Just detach the ref so this component stops using it.
            detectorRef.current = null;
        };
    }, []);

    // ── Start camera stream ─────────────────────────────────────────────────
    const startCamera = useCallback(async (mode) => {
        // Stop existing stream
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(t => t.stop());
            streamRef.current = null;
        }

        const constraints = {
            video: {
                facingMode: mode,
                width: { ideal: 640 },
                height: { ideal: 480 },
            },
        };

        try {
            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
            }
        } catch (err) {
            // Fallback: try without specific facingMode
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { width: { ideal: 640 }, height: { ideal: 480 } },
                });
                streamRef.current = stream;
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    await videoRef.current.play();
                }
            } catch (fallbackErr) {
                console.error('[Camera] Unable to access camera:', fallbackErr);
                setLoadError('Camera unavailable. Please grant camera permission or use file upload.');
            }
        }
    }, []);

    // Start camera when loading is done (and on facing mode change)
    useEffect(() => {
        if (!isLoading) {
            startCamera(facingMode);
        }

        return () => {
            if (animFrameRef.current) {
                cancelAnimationFrame(animFrameRef.current);
                animFrameRef.current = null;
            }
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(t => t.stop());
                streamRef.current = null;
            }
        };
    }, [isLoading, facingMode, startCamera]);

    // ── Flip camera ─────────────────────────────────────────────────────────
    const flipCamera = () => {
        setFacingMode(prev => prev === 'user' ? 'environment' : 'user');
        // Reset detection state on flip
        stableStartRef.current = null;
        countdownStartRef.current = null;
        setFaceStatus('searching');
        setCountdownValue(3);
    };

    // ── Capture photo (from video feed) ─────────────────────────────────────
    const doCapture = useCallback(() => {
        const video = videoRef.current;
        const canvas = captureCanvasRef.current;
        if (!video || !canvas) return;

        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');

        // Mirror for selfie camera
        if (facingMode === 'user') {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
        }

        ctx.drawImage(video, 0, 0);

        canvas.toBlob((blob) => {
            if (blob) {
                setCapturedBlob(blob);
                setCapturedUrl(URL.createObjectURL(blob));
                // Stop the detection loop
                if (animFrameRef.current) {
                    cancelAnimationFrame(animFrameRef.current);
                    animFrameRef.current = null;
                }
            }
        }, 'image/jpeg', 0.92);
    }, [facingMode]);

    // ── Detection + overlay loop ────────────────────────────────────────────
    useEffect(() => {
        if (isLoading || capturedBlob) return;

        let lastTimestamp = -1;

        const detectLoop = () => {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            const detector = detectorRef.current;

            if (!video || !canvas || video.readyState < 2) {
                animFrameRef.current = requestAnimationFrame(detectLoop);
                return;
            }

            const ctx = canvas.getContext('2d');
            const vw = video.videoWidth;
            const vh = video.videoHeight;

            // Sync canvas size to video
            if (canvas.width !== vw || canvas.height !== vh) {
                canvas.width = vw;
                canvas.height = vh;
            }

            ctx.clearRect(0, 0, vw, vh);

            const now = performance.now();

            // Only run detection if we have a detector and timestamp is different
            if (detector && now !== lastTimestamp) {
                lastTimestamp = now;

                try {
                    const results = detector.detectForVideo(video, now);
                    const detections = results?.detections || [];

                    if (detections.length > 0) {
                        // Use the highest-confidence face
                        const face = detections.reduce((best, d) =>
                            (d.categories?.[0]?.score || 0) > (best.categories?.[0]?.score || 0) ? d : best
                        );

                        const bb = face.boundingBox;
                        if (bb) {
                            // Mirror coordinates for selfie camera
                            let drawX = bb.originX;
                            let drawW = bb.width;
                            if (facingMode === 'user') {
                                drawX = vw - bb.originX - bb.width;
                            }

                            const faceRatio = bb.width / vw;
                            const faceCenterX = (bb.originX + bb.width / 2) / vw;
                            const faceCenterY = (bb.originY + bb.height / 2) / vh;
                            const centerOffsetX = Math.abs(faceCenterX - 0.5);
                            const centerOffsetY = Math.abs(faceCenterY - 0.5);

                            const isCentered = centerOffsetX < CENTER_TOLERANCE && centerOffsetY < CENTER_TOLERANCE;
                            const isGoodSize = faceRatio >= MIN_FACE_RATIO && faceRatio <= MAX_FACE_RATIO;
                            const isWellPositioned = isCentered && isGoodSize;

                            // Draw bounding box
                            ctx.lineWidth = 3;
                            ctx.strokeStyle = isWellPositioned ? '#22c55e' : '#f59e0b'; // green or amber
                            ctx.shadowColor = isWellPositioned ? 'rgba(34, 197, 94, 0.4)' : 'rgba(245, 158, 11, 0.4)';
                            ctx.shadowBlur = 12;

                            // Rounded rect
                            const r = 12;
                            ctx.beginPath();
                            ctx.moveTo(drawX + r, bb.originY);
                            ctx.lineTo(drawX + drawW - r, bb.originY);
                            ctx.arcTo(drawX + drawW, bb.originY, drawX + drawW, bb.originY + r, r);
                            ctx.lineTo(drawX + drawW, bb.originY + bb.height - r);
                            ctx.arcTo(drawX + drawW, bb.originY + bb.height, drawX + drawW - r, bb.originY + bb.height, r);
                            ctx.lineTo(drawX + r, bb.originY + bb.height);
                            ctx.arcTo(drawX, bb.originY + bb.height, drawX, bb.originY + bb.height - r, r);
                            ctx.lineTo(drawX, bb.originY + r);
                            ctx.arcTo(drawX, bb.originY, drawX + r, bb.originY, r);
                            ctx.closePath();
                            ctx.stroke();
                            ctx.shadowBlur = 0;

                            // Draw keypoints
                            if (face.keypoints) {
                                for (const kp of face.keypoints) {
                                    let kpX = kp.x * vw;
                                    if (facingMode === 'user') kpX = vw - kpX;
                                    const kpY = kp.y * vh;
                                    ctx.fillStyle = isWellPositioned ? '#22c55e' : '#f59e0b';
                                    ctx.beginPath();
                                    ctx.arc(kpX, kpY, 3, 0, 2 * Math.PI);
                                    ctx.fill();
                                }
                            }

                            // Status label on bounding box
                            let statusLabel = '';
                            if (!isGoodSize) {
                                statusLabel = faceRatio < MIN_FACE_RATIO ? 'Move closer' : 'Move back';
                            } else if (!isCentered) {
                                statusLabel = 'Center your face';
                            } else {
                                statusLabel = 'Perfect!';
                            }

                            ctx.font = 'bold 13px Inter, system-ui, sans-serif';
                            ctx.fillStyle = isWellPositioned ? '#22c55e' : '#f59e0b';
                            const labelX = facingMode === 'user' ? drawX : drawX;
                            ctx.fillText(statusLabel, labelX, bb.originY - 8);

                            // ── Auto-capture logic ──────────────────────────
                            if (autoCapture && isWellPositioned) {
                                if (!stableStartRef.current) {
                                    stableStartRef.current = now;
                                }
                                const stableDuration = now - stableStartRef.current;

                                if (stableDuration >= STABILITY_DURATION) {
                                    // Start countdown
                                    if (!countdownStartRef.current) {
                                        countdownStartRef.current = now;
                                        setFaceStatus('countdown');
                                    }
                                    const countdownElapsed = now - countdownStartRef.current;
                                    const remaining = Math.ceil((COUNTDOWN_DURATION - countdownElapsed) / 1000);

                                    if (remaining > 0) {
                                        setCountdownValue(remaining);

                                        // Draw countdown circle
                                        const progress = countdownElapsed / COUNTDOWN_DURATION;
                                        const cx = vw / 2;
                                        const cy = vh / 2;
                                        const radius = 40;

                                        // Semi-transparent backdrop
                                        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
                                        ctx.beginPath();
                                        ctx.arc(cx, cy, radius + 6, 0, 2 * Math.PI);
                                        ctx.fill();

                                        // Progress ring
                                        ctx.strokeStyle = '#22c55e';
                                        ctx.lineWidth = 5;
                                        ctx.lineCap = 'round';
                                        ctx.beginPath();
                                        ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + progress * 2 * Math.PI);
                                        ctx.stroke();

                                        // Countdown number
                                        ctx.font = 'bold 32px Inter, system-ui, sans-serif';
                                        ctx.fillStyle = 'white';
                                        ctx.textAlign = 'center';
                                        ctx.textBaseline = 'middle';
                                        ctx.fillText(remaining.toString(), cx, cy);
                                        ctx.textAlign = 'start';
                                        ctx.textBaseline = 'alphabetic';
                                    } else {
                                        // Countdown complete — capture!
                                        doCapture();
                                        return; // Exit loop
                                    }
                                } else {
                                    setFaceStatus('ready');
                                }
                            } else if (autoCapture && !isWellPositioned) {
                                // Reset stability timer if face moves out
                                stableStartRef.current = null;
                                countdownStartRef.current = null;
                                setFaceStatus('adjusting');
                                setCountdownValue(3);
                            } else {
                                setFaceStatus(isWellPositioned ? 'ready' : 'adjusting');
                            }
                        }
                    } else {
                        // No face detected
                        stableStartRef.current = null;
                        countdownStartRef.current = null;
                        setFaceStatus('searching');
                        setCountdownValue(3);

                        // Draw guide oval
                        const cx = vw / 2;
                        const cy = vh * 0.45;
                        const rx = vw * 0.18;
                        const ry = vh * 0.28;

                        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
                        ctx.lineWidth = 2;
                        ctx.setLineDash([10, 8]);
                        ctx.beginPath();
                        ctx.ellipse(cx, cy, rx, ry, 0, 0, 2 * Math.PI);
                        ctx.stroke();
                        ctx.setLineDash([]);

                        // "Position your face" label
                        ctx.font = 'bold 14px Inter, system-ui, sans-serif';
                        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
                        ctx.textAlign = 'center';
                        ctx.fillText('Position your face here', cx, cy + ry + 24);
                        ctx.textAlign = 'start';
                    }
                } catch (detErr) {
                    // Detection can fail intermittently — just skip this frame
                }
            }

            animFrameRef.current = requestAnimationFrame(detectLoop);
        };

        // Small delay to let video settle
        const timer = setTimeout(() => {
            animFrameRef.current = requestAnimationFrame(detectLoop);
        }, 300);

        return () => {
            clearTimeout(timer);
            if (animFrameRef.current) {
                cancelAnimationFrame(animFrameRef.current);
                animFrameRef.current = null;
            }
        };
    }, [isLoading, capturedBlob, autoCapture, facingMode, doCapture]);

    // ── Retake ──────────────────────────────────────────────────────────────
    const handleRetake = () => {
        if (capturedUrl) URL.revokeObjectURL(capturedUrl);
        setCapturedBlob(null);
        setCapturedUrl(null);
        stableStartRef.current = null;
        countdownStartRef.current = null;
        setFaceStatus('searching');
        setCountdownValue(3);
    };

    // ── Use Photo ───────────────────────────────────────────────────────────
    const handleUsePhoto = () => {
        if (capturedBlob) {
            const file = new File([capturedBlob], `${studentId}_ai_capture.jpg`, { type: 'image/jpeg' });
            onCapture(file);
        }
    };

    // ── Manual capture ──────────────────────────────────────────────────────
    const handleManualCapture = () => {
        doCapture();
    };

    // ── Close / cleanup ─────────────────────────────────────────────────────
    const handleClose = () => {
        if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
        if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
        if (capturedUrl) URL.revokeObjectURL(capturedUrl);
        onClose();
    };

    // ── Status badge text ───────────────────────────────────────────────────
    const getStatusBadge = () => {
        switch (faceStatus) {
            case 'searching':
                return { text: 'Looking for face…', color: 'gray' };
            case 'adjusting':
                return { text: 'Adjusting…', color: 'yellow' };
            case 'ready':
                return { text: 'Face detected ✓', color: 'green' };
            case 'countdown':
                return { text: `Capturing in ${countdownValue}…`, color: 'blue' };
            default:
                return { text: '', color: 'gray' };
        }
    };

    const status = getStatusBadge();

    // ════════════════════════════════════════════════════════════════════════
    // RENDER — single return block.
    // The <video> and detection <canvas> stay mounted for the entire
    // component lifetime. Loading spinner and captured-preview are
    // overlays on top of the always-live video feed. This prevents the
    // DOM unmount/remount cycle that killed the camera stream on retake.
    // ════════════════════════════════════════════════════════════════════════

    const isLive = !isLoading && !capturedBlob;
    const isCaptured = !!(capturedBlob && capturedUrl);

    return (
        <VStack spacing={3} w="full">
            {/* Error banner (non-blocking — still allows manual capture) */}
            {loadError && (
                <Box bg="orange.50" border="1px solid" borderColor="orange.200" borderRadius="lg" px={3} py={2} w="full">
                    <Text fontSize="xs" color="orange.700">{loadError}</Text>
                </Box>
            )}

            {/* Top controls: AI toggle + flip — visible when live */}
            {isLive && (
                <Flex w="full" justify="space-between" align="center" px={1}>
                    <HStack spacing={2}>
                        <HStack
                            bg={autoCapture ? 'blue.50' : 'gray.100'}
                            borderRadius="full"
                            px={3}
                            py={1.5}
                            spacing={2}
                            border="1px solid"
                            borderColor={autoCapture ? 'blue.200' : 'gray.200'}
                            transition="all 0.2s"
                        >
                            <Icon
                                as={SparklesIcon}
                                boxSize={3.5}
                                color={autoCapture ? 'blue.500' : 'gray.400'}
                            />
                            <Text fontSize="xs" fontWeight="semibold" color={autoCapture ? 'blue.700' : 'gray.500'}>
                                {autoCapture ? 'AI Auto-Capture' : 'Manual'}
                            </Text>
                            <Switch
                                size="sm"
                                colorScheme="blue"
                                isChecked={autoCapture}
                                onChange={() => {
                                    setAutoCapture(!autoCapture);
                                    stableStartRef.current = null;
                                    countdownStartRef.current = null;
                                    setFaceStatus('searching');
                                    setCountdownValue(3);
                                }}
                                isDisabled={!!loadError}
                            />
                        </HStack>
                    </HStack>

                    <IconButton
                        icon={<ArrowPathIcon className="h-4 w-4" />}
                        size="sm"
                        borderRadius="full"
                        bg="gray.100"
                        color="gray.600"
                        _hover={{ bg: 'gray.200' }}
                        onClick={flipCamera}
                        aria-label="Flip camera"
                    />
                </Flex>
            )}

            {/* ── Always-mounted camera container ─────────────────────────── */}
            <Box
                position="relative"
                w="full"
                borderRadius="xl"
                overflow="hidden"
                border="2px solid"
                borderColor={
                    isCaptured
                        ? 'green.300'
                        : faceStatus === 'ready' || faceStatus === 'countdown'
                            ? 'rgba(34, 197, 94, 0.5)'
                            : faceStatus === 'adjusting'
                                ? 'rgba(245, 158, 11, 0.4)'
                                : 'rgba(59, 130, 246, 0.3)'
                }
                transition="border-color 0.3s"
            >
                {/* Video element — ALWAYS mounted, never removed from DOM */}
                <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    style={{
                        width: '100%',
                        maxHeight: '400px',
                        objectFit: 'cover',
                        transform: facingMode === 'user' ? 'scaleX(-1)' : 'none',
                        display: 'block',
                    }}
                />
                {/* Detection overlay canvas — ALWAYS mounted */}
                <canvas
                    ref={canvasRef}
                    style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: '100%',
                        pointerEvents: 'none',
                        transform: facingMode === 'user' ? 'scaleX(-1)' : 'none',
                        opacity: isCaptured ? 0 : 1,
                    }}
                />
                {/* Hidden capture canvas */}
                <canvas ref={captureCanvasRef} style={{ display: 'none' }} />

                {/* ── OVERLAY: Loading spinner ────────────────────────────── */}
                {isLoading && (
                    <Flex
                        position="absolute"
                        inset={0}
                        bg="rgba(255, 255, 255, 0.92)"
                        align="center"
                        justify="center"
                        zIndex={10}
                        borderRadius="xl"
                    >
                        <VStack spacing={4}>
                            <Spinner size="lg" color="blue.500" thickness="3px" />
                            <VStack spacing={1}>
                                <HStack spacing={2}>
                                    <Icon as={SparklesIcon} boxSize={4} color="blue.500" />
                                    <Text fontSize="sm" fontWeight="semibold" color="gray.700">
                                        Loading AI Face Detection
                                    </Text>
                                </HStack>
                                <Text fontSize="xs" color="gray.400">
                                    Powered by Google • runs on your device
                                </Text>
                            </VStack>
                        </VStack>
                    </Flex>
                )}

                {/* ── OVERLAY: Captured photo preview ────────────────────── */}
                {isCaptured && (
                    <Flex
                        position="absolute"
                        inset={0}
                        zIndex={10}
                        direction="column"
                    >
                        <img
                            src={capturedUrl}
                            alt="Captured"
                            style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                            }}
                        />
                        <Badge
                            position="absolute"
                            top={3}
                            left="50%"
                            transform="translateX(-50%)"
                            bg="rgba(34, 197, 94, 0.9)"
                            color="white"
                            borderRadius="full"
                            px={3}
                            py={1}
                            fontSize="xs"
                            fontWeight="bold"
                        >
                            <HStack spacing={1}>
                                <Icon as={CheckIcon} boxSize={3} />
                                <Text>Photo Captured</Text>
                            </HStack>
                        </Badge>
                    </Flex>
                )}

                {/* ── Live status badge (hidden during capture/loading) ──── */}
                {isLive && (
                    <Badge
                        position="absolute"
                        top={3}
                        left="50%"
                        transform="translateX(-50%)"
                        bg={`${status.color}.500`}
                        color="white"
                        borderRadius="full"
                        px={3}
                        py={1}
                        fontSize="xs"
                        fontWeight="bold"
                        opacity={0.9}
                        transition="all 0.3s"
                        zIndex={5}
                    >
                        {status.text}
                    </Badge>
                )}

                {/* ── Live bottom controls (hidden during capture/loading) ─ */}
                {isLive && (
                    <HStack
                        position="absolute"
                        bottom={3}
                        left="50%"
                        transform="translateX(-50%)"
                        spacing={3}
                        zIndex={5}
                    >
                        {/* Manual capture button — only visible when auto-capture is OFF */}
                        {!autoCapture && (
                            <Button
                                size="md"
                                colorScheme="blue"
                                borderRadius="full"
                                onClick={handleManualCapture}
                                leftIcon={<CameraIcon className="h-5 w-5" />}
                                shadow="lg"
                            >
                                Capture
                            </Button>
                        )}

                        <IconButton
                            icon={<XMarkIcon className="h-5 w-5" />}
                            borderRadius="full"
                            colorScheme="red"
                            variant="solid"
                            size="md"
                            onClick={handleClose}
                            aria-label="Close camera"
                            shadow="lg"
                        />
                    </HStack>
                )}
            </Box>

            {/* ── Captured preview buttons (below the camera box) ─────────── */}
            {isCaptured && (
                <HStack spacing={3} w="full" justify="center">
                    <Button
                        size="md"
                        variant="outline"
                        borderColor="gray.300"
                        color="gray.700"
                        _hover={{ bg: 'gray.50', borderColor: 'blue.400' }}
                        leftIcon={<ArrowPathIcon className="h-4 w-4" />}
                        onClick={handleRetake}
                    >
                        Retake
                    </Button>
                    <Button
                        size="md"
                        colorScheme="blue"
                        leftIcon={<CheckIcon className="h-4 w-4" />}
                        onClick={handleUsePhoto}
                    >
                        Use Photo
                    </Button>
                </HStack>
            )}

            {/* Help text — only when live */}
            {isLive && (
                <Text fontSize="xs" color="gray.400" textAlign="center" px={2}>
                    {autoCapture
                        ? 'Position your face in the frame — photo will be captured automatically when your face is centered and steady'
                        : 'Position your face and tap Capture when ready'
                    }
                </Text>
            )}
        </VStack>
    );
}

/* ════════════════════════════════════════════════════════════════════════
   SERVER / BUILD SETUP — nothing new to install on the backend server.
   This is purely a frontend static-asset step. See the companion
   `setup-mediapipe-assets.sh` script and package.json changes shared
   alongside this file for the exact commands.
   ════════════════════════════════════════════════════════════════════════ */