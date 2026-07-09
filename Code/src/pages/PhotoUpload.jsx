// src/pages/PhotoUpload.jsx
// Public Photo Upload Portal — accessible at /PhotoUpload without login.
// Students validate their ID, see a big FLAME-style ID card, tap the photo to
// capture/upload via a pop-up modal, and use the pencil icon to edit DOB + Blood Group inline.
// Features: webcam capture (front cam on laptop, back cam on phone), drag-and-drop,
// live preview, 20-minute session timer, responsive mobile-first design.

import { useState, useEffect, useRef, useCallback, Fragment } from 'react';
import {
    Box,
    VStack,
    HStack,
    Text,
    Input,
    Button,
    Select,
    Card,
    CardBody,
    Flex,
    Icon,
    useToast,
    Badge,
    Image,
    FormControl,
    FormLabel,
    InputGroup,
    InputLeftElement,
    Alert,
    AlertIcon,
    AlertDescription,
    IconButton,
    Tooltip,
    Circle,
    Modal,
    ModalOverlay,
    ModalContent,
    ModalHeader,
    ModalCloseButton,
    ModalBody,
    useDisclosure,
} from '@chakra-ui/react';
import {
    CameraIcon,
    ArrowUpTrayIcon,
    CheckCircleIcon,
    ShieldCheckIcon,
    IdentificationIcon,
    XMarkIcon,
    ArrowPathIcon,
    UserIcon,
    PencilSquareIcon,
    CheckIcon,
    SparklesIcon,
} from '@heroicons/react/24/outline';
import photoPortalService from '../services/photoPortalService';

// ─── Constants ───────────────────────────────────────────────────────────────
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const SESSION_DURATION = 1200; // 20 minutes in seconds

// ─── Detect mobile device ────────────────────────────────────────────────────
const isMobile = () => /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

// ─── Get Initials Helper ──────────────────────────────────────────────────────
const getInitials = (name) => {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

// ─── Step Indicator ──────────────────────────────────────────────────────────
function StepIndicator({ currentStep }) {
    const steps = [
        { key: 'validate', label: 'Verify ID' },
        { key: 'upload', label: 'Photo & Details' },
        { key: 'success', label: 'Done' },
    ];
    const currentIndex = steps.findIndex(s => s.key === currentStep);

    return (
        <HStack spacing={0} w="full" maxW="360px" mx="auto" mb={{ base: 6, md: 8 }}>
            {steps.map((s, idx) => (
                <Fragment key={s.key}>
                    <VStack spacing={1} flex="0 0 auto">
                        <Circle
                            size="30px"
                            bg={idx <= currentIndex ? 'linear-gradient(135deg, #1e3a8a, #2563EB)' : 'gray.200'}
                            color={idx <= currentIndex ? 'white' : 'gray.500'}
                            fontWeight="bold"
                            fontSize="xs"
                            border={idx === currentIndex ? '2px solid #f2c14e' : 'none'}
                            transition="all 0.3s"
                        >
                            {idx < currentIndex ? <CheckIcon className="h-3.5 w-3.5" /> : idx + 1}
                        </Circle>
                        <Text fontSize="9px" fontWeight="semibold" color={idx <= currentIndex ? 'gray.700' : 'gray.400'} textAlign="center" whiteSpace="nowrap">
                            {s.label}
                        </Text>
                    </VStack>
                    {idx < steps.length - 1 && (
                        <Box flex={1} h="2px" bg={idx < currentIndex ? '#2563EB' : 'gray.200'} mx={1} mt="-14px" transition="all 0.3s" />
                    )}
                </Fragment>
            ))}
        </HStack>
    );
}

// ─── Big FLAME-style ID Card ─────────────────────────────────────────────────
function IDCardDisplay({
    studentInfo,
    photo,
    dob,
    bloodGroup,
    editable = false,
    isEditing = false,
    tempDob,
    tempBloodGroup,
    onStartEdit,
    onSaveEdit,
    onCancelEdit,
    onTempDobChange,
    onTempBloodGroupChange,
    onPhotoClick,
}) {
    const hasPhoto = Boolean(photo);

    return (
        <Box
            maxW="640px"
            w="full"
            mx="auto"
            borderRadius="2xl"
            overflow="hidden"
            border="2px solid"
            borderColor="#f2c14e"
            boxShadow="0 12px 32px rgba(15, 23, 42, 0.08)"
            bg="white"
        >
            {/* Top branding */}
            <Flex justify="space-between" align="flex-start" px={{ base: 5, sm: 7 }} py={5} bg="white">
                <HStack spacing={3}>
                    <Image src="/Images/FLAME.png" alt="FLAME Logo" w="46px" h="46px" />
                    <Text fontSize={{ base: 'md', sm: 'lg' }} fontWeight="extrabold" color="gray.800" letterSpacing="tight" lineHeight="1.15">
                        FLAME<br />UNIVERSITY
                    </Text>
                </HStack>
                <VStack spacing={1} align="end">
                    <Badge bg="gray.100" color="gray.600" fontSize="8px" borderRadius="full" px={2} py={0.5} fontWeight="semibold">
                        ✓ VERIFIED
                    </Badge>
                    <VStack spacing={0} align="end" display={{ base: 'none', sm: 'flex' }}>
                        <Text fontSize="9px" color="gray.400">GAT No. 1270, Lavale,</Text>
                        <Text fontSize="9px" color="gray.400">Off. Pune-Bangalore Highway,</Text>
                        <Text fontSize="9px" color="gray.400">Pune 412115, India.</Text>
                    </VStack>
                </VStack>
            </Flex>

            <Box h="1px" bg="gray.100" />

            {/* Main body: photo | details */}
            <Flex position="relative" minH={{ base: '200px', sm: '240px' }}>
                {/* Photo box — wide, clearly an upload target when empty */}
                <Box
                    w={{ base: '38%', sm: '42%' }}
                    flexShrink={0}
                    position="relative"
                    bg={hasPhoto ? 'gray.100' : 'gray.50'}
                    borderRight="1px solid"
                    borderColor="gray.100"
                    cursor={editable ? 'pointer' : 'default'}
                    onClick={editable ? onPhotoClick : undefined}
                    role="group"
                    _hover={editable ? { bg: hasPhoto ? 'gray.100' : 'gray.100' } : undefined}
                    transition="background 0.2s"
                >
                    {hasPhoto ? (
                        <Image src={photo} alt="Student" position="absolute" inset={0} w="100%" h="100%" objectFit="cover" />
                    ) : (
                        <VStack
                            w="100%"
                            h="100%"
                            align="center"
                            justify="center"
                            spacing={2}
                            p={2}
                            border={editable ? '2px dashed' : 'none'}
                            borderColor="gray.300"
                            m={editable ? 2 : 0}
                            borderRadius="lg"
                        >
                            <Icon as={editable ? ArrowUpTrayIcon : UserIcon} className="h-7 w-7" style={{ color: '#94a3b8' }} />
                            {editable && (
                                <Text fontSize={{ base: '10px', sm: 'xs' }} color="gray.500" fontWeight="semibold" textAlign="center" px={2}>
                                    Tap to add photo
                                </Text>
                            )}
                        </VStack>
                    )}
                    {editable && (
                        <Tooltip label={hasPhoto ? 'Change photo' : 'Add photo'} placement="top" hasArrow>
                            <Flex
                                className="camera-badge"
                                position="absolute"
                                bottom={2}
                                right={2}
                                w="32px"
                                h="32px"
                                borderRadius="full"
                                bg="white"
                                align="center"
                                justify="center"
                                shadow="md"
                                border="1px solid"
                                borderColor="gray.300"
                                transition="transform 0.2s"
                                _groupHover={{ transform: 'scale(1.1)' }}
                            >
                                <CameraIcon className="h-4 w-4" style={{ color: '#475569' }} />
                            </Flex>
                        </Tooltip>
                    )}
                </Box>

                {/* Details panel */}
                <Box flex={1} bg="white" px={{ base: 4, sm: 6 }} py={4} position="relative">
                    {editable && !isEditing && (
                        <IconButton
                            icon={<PencilSquareIcon className="h-4 w-4" />}
                            size="xs"
                            position="absolute"
                            top={3}
                            right={3}
                            borderRadius="full"
                            bg="gray.100"
                            color="gray.600"
                            _hover={{ bg: 'gray.200' }}
                            onClick={onStartEdit}
                            aria-label="Edit details"
                        />
                    )}
                    {editable && isEditing && (
                        <HStack position="absolute" top={3} right={3} spacing={1}>
                            <IconButton
                                icon={<CheckIcon className="h-4 w-4" />}
                                size="xs"
                                borderRadius="full"
                                colorScheme="green"
                                onClick={onSaveEdit}
                                aria-label="Save details"
                            />
                            <IconButton
                                icon={<XMarkIcon className="h-4 w-4" />}
                                size="xs"
                                borderRadius="full"
                                bg="gray.100"
                                color="gray.600"
                                _hover={{ bg: 'gray.200' }}
                                onClick={onCancelEdit}
                                aria-label="Cancel edit"
                            />
                        </HStack>
                    )}

                    <Text fontSize={{ base: 'md', sm: 'xl' }} fontWeight="bold" color="gray.800" noOfLines={1} pr={10}>
                        {studentInfo?.student_name || '—'}
                    </Text>
                    <Text fontSize="xs" fontWeight="semibold" color="gray.400" mb={3}>
                        {studentInfo?.student_id || ''}
                    </Text>

                    <VStack align="stretch" spacing={0} fontSize="sm">
                        <HStack justify="space-between" align="center" py={2} borderTop="1px solid" borderColor="gray.100">
                            <Text color="gray.400" fontWeight="semibold" fontSize="xs" flexShrink={0}>DOB</Text>
                            {isEditing ? (
                                <Input
                                    type="date"
                                    size="xs"
                                    value={tempDob}
                                    onChange={e => onTempDobChange(e.target.value)}
                                    bg="white"
                                    color="gray.800"
                                    border="1px solid"
                                    borderColor="gray.300"
                                    borderRadius="md"
                                    w={{ base: '120px', sm: '140px' }}
                                    h="24px"
                                    fontSize="11px"
                                    px={1}
                                />
                            ) : (
                                <Text fontWeight="medium" color="gray.700">{dob ? new Date(dob).toLocaleDateString('en-GB') : 'Not set'}</Text>
                            )}
                        </HStack>
                        <HStack justify="space-between" py={2} borderTop="1px solid" borderColor="gray.100">
                            <Text color="gray.400" fontWeight="semibold" fontSize="xs">Batch</Text>
                            <Text fontWeight="medium" color="gray.700">{studentInfo?.batch || 'N/A'}</Text>
                        </HStack>
                        <HStack justify="space-between" align="center" py={2} borderTop="1px solid" borderBottom="1px solid" borderColor="gray.100">
                            <Text color="gray.400" fontWeight="semibold" fontSize="xs" flexShrink={0}>Blood</Text>
                            {isEditing ? (
                                <Select
                                    size="xs"
                                    value={tempBloodGroup}
                                    onChange={e => onTempBloodGroupChange(e.target.value)}
                                    bg="white"
                                    color="gray.800"
                                    border="1px solid"
                                    borderColor="gray.300"
                                    borderRadius="md"
                                    w={{ base: '84px', sm: '96px' }}
                                    h="24px"
                                    fontSize="11px"
                                >
                                    <option value="">--</option>
                                    {BLOOD_GROUPS.map(bg => (
                                        <option key={bg} value={bg}>{bg}</option>
                                    ))}
                                </Select>
                            ) : (
                                <Text fontWeight="medium" color="gray.700">{bloodGroup || 'Not set'}</Text>
                            )}
                        </HStack>
                    </VStack>
                </Box>
            </Flex>

            {/* Bottom footer strip */}
            <Flex justify="space-between" align="center" px={{ base: 5, sm: 7 }} py={3} bg="gray.50" borderTop="1px solid" borderColor="gray.100">
                <VStack spacing={0} align="start">
                    <Text fontSize="10px" color="gray.400">www.flame.edu.in</Text>
                    <Text fontSize="10px" color="gray.400">Helpline +91-86009 98501</Text>
                </VStack>
                <Text fontSize="10px" fontWeight="semibold" color="gray.400" letterSpacing="wide">
                    STUDENT ID CARD
                </Text>
            </Flex>
        </Box>
    );
}

export default function PhotoUpload() {
    // ── State ────────────────────────────────────────────────────────────────
    const [step, setStep] = useState('validate'); // 'validate' | 'upload' | 'success'
    const [studentId, setStudentId] = useState('');
    const [isValidating, setIsValidating] = useState(false);
    const [isUploading, setIsUploading] = useState(false);

    // Validated data
    const [portalToken, setPortalToken] = useState('');
    const [studentInfo, setStudentInfo] = useState(null);
    const [existingPhotoUrl, setExistingPhotoUrl] = useState(null);
    const [isLoggingOut, setIsLoggingOut] = useState(false);

    // Upload form
    const [photoFile, setPhotoFile] = useState(null);
    const [photoPreview, setPhotoPreview] = useState(null);
    const [dob, setDob] = useState('');
    const [bloodGroup, setBloodGroup] = useState('');

    // Inline detail editing (DOB + Blood Group)
    const [isEditingDetails, setIsEditingDetails] = useState(false);
    const [tempDob, setTempDob] = useState('');
    const [tempBloodGroup, setTempBloodGroup] = useState('');

    // Photo capture/upload modal
    const { isOpen, onOpen, onClose } = useDisclosure();

    // Webcam
    const [showWebcam, setShowWebcam] = useState(false);
    const [webcamStream, setWebcamStream] = useState(null);
    const videoRef = useRef(null);
    const canvasRef = useRef(null);

    // Session timer
    const [timeLeft, setTimeLeft] = useState(SESSION_DURATION);
    const timerRef = useRef(null);

    // Drag and drop
    const [isDragging, setIsDragging] = useState(false);
    const fileInputRef = useRef(null);

    const toast = useToast();

    // ── Timer countdown ──────────────────────────────────────────────────────
    useEffect(() => {
        if (step === 'upload' && timeLeft > 0) {
            timerRef.current = setInterval(() => {
                setTimeLeft(prev => {
                    if (prev <= 1) {
                        clearInterval(timerRef.current);
                        toast({
                            title: 'Session Expired',
                            description: 'Your session has expired. Please validate again.',
                            status: 'error',
                            duration: 5000,
                        });
                        handleReset();
                        return 0;
                    }
                    return prev - 1;
                });
            }, 1000);
        }
        return () => clearInterval(timerRef.current);
    }, [step]);

    // ── Format timer ─────────────────────────────────────────────────────────
    const formatTime = (secs) => {
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m}:${s.toString().padStart(2, '0')}`;
    };

    // ── Cleanup webcam on unmount ────────────────────────────────────────────
    useEffect(() => {
        return () => {
            if (webcamStream) {
                webcamStream.getTracks().forEach(t => t.stop());
            }
        };
    }, [webcamStream]);

    // ── Handle Reset ─────────────────────────────────────────────────────────
    const handleReset = () => {
        setStep('validate');
        setStudentId('');
        setPortalToken('');
        setStudentInfo(null);
        if (existingPhotoUrl) {
            URL.revokeObjectURL(existingPhotoUrl);
        }
        setExistingPhotoUrl(null);
        setPhotoFile(null);
        setPhotoPreview(null);
        setDob('');
        setBloodGroup('');
        setIsEditingDetails(false);
        setTimeLeft(SESSION_DURATION);
        stopWebcam();
        onClose();
        clearInterval(timerRef.current);
    };

    // ── Step 1: Validate Student ID ──────────────────────────────────────────
    const handleValidate = async () => {
        if (!studentId.trim()) {
            toast({ title: 'Enter Student ID', status: 'warning', duration: 3000 });
            return;
        }

        setIsValidating(true);
        try {
            const result = await photoPortalService.validateStudent(studentId);
            setPortalToken(result.token);
            setStudentInfo(result.student);
            setDob(result.student.dob || '');
            setBloodGroup(result.student.blood_group || '');
            setTimeLeft(result.expires_in || SESSION_DURATION);
            setStep('upload');

            if (result.student.has_existing_photo) {
                toast({
                    title: 'Existing Photo Found',
                    description: 'You already have a photo on file. Uploading a new one will replace it.',
                    status: 'info',
                    duration: 5000,
                });

                // Securely fetch existing photo
                try {
                    console.log('[PhotoPortal] Fetching existing photo with token:', result.token ? 'present' : 'missing');
                    const photoBlob = await photoPortalService.fetchExistingPhoto(result.token);
                    console.log('[PhotoPortal] Photo blob received:', photoBlob?.size, 'bytes, type:', photoBlob?.type);
                    const photoUrl = URL.createObjectURL(photoBlob);
                    console.log('[PhotoPortal] Photo blob URL created:', photoUrl);
                    setExistingPhotoUrl(photoUrl);
                    
                    // Pre-populate photoFile and preview with the existing photo blob
                    const file = new File([photoBlob], `${studentId}.jpg`, { type: photoBlob.type || 'image/jpeg' });
                    setPhotoFile(file);
                    setPhotoPreview(photoUrl);
                    console.log('[PhotoPortal] photoFile and photoPreview set successfully');
                } catch (photoErr) {
                    console.error("[PhotoPortal] Failed to fetch existing photo:", photoErr);
                    toast({
                        title: 'Could not load existing photo',
                        description: photoErr.message || 'Photo fetch failed',
                        status: 'warning',
                        duration: 5000,
                    });
                }
            }
        } catch (error) {
            toast({
                title: 'Validation Failed',
                description: error.message,
                status: 'error',
                duration: 5000,
            });
        } finally {
            setIsValidating(false);
        }
    };

    // ── Terminate/Cancel Session ─────────────────────────────────────────────
    const handleLogout = async () => {
        setIsLoggingOut(true);
        try {
            await photoPortalService.logout(portalToken);
            toast({
                title: 'Session Ended',
                description: 'Your session has been terminated and tokens cleared.',
                status: 'success',
                duration: 3000,
            });
        } catch (error) {
            console.error("Logout error:", error.message);
        } finally {
            setIsLoggingOut(false);
            handleReset();
        }
    };

    // ── Inline detail editing (DOB + Blood Group) ───────────────────────────
    const handleStartEdit = () => {
        setTempDob(dob);
        setTempBloodGroup(bloodGroup);
        setIsEditingDetails(true);
    };

    const handleSaveEdit = () => {
        setDob(tempDob);
        setBloodGroup(tempBloodGroup);
        setIsEditingDetails(false);
        toast({
            title: 'Details Updated',
            description: "Looks good — this will be saved together with your photo.",
            status: 'success',
            duration: 2500,
        });
    };

    const handleCancelEdit = () => {
        setIsEditingDetails(false);
    };

    // ── File selection ───────────────────────────────────────────────────────
    const handleFileSelect = (file) => {
        if (!file) return;

        if (!['image/jpeg', 'image/png', 'image/jpg'].includes(file.type)) {
            toast({ title: 'Invalid file type', description: 'Only JPEG and PNG are allowed', status: 'error', duration: 3000 });
            return;
        }
        if (file.size > MAX_FILE_SIZE) {
            toast({ title: 'File too large', description: 'Maximum file size is 5MB', status: 'error', duration: 3000 });
            return;
        }

        setPhotoFile(file);
        setPhotoPreview(URL.createObjectURL(file));
        setShowWebcam(false);
        stopWebcam();
        onClose();
        toast({ title: 'Photo added', description: 'It now appears on your ID card.', status: 'success', duration: 2500 });
    };

    // ── Drag and Drop ────────────────────────────────────────────────────────
    const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
    const handleDragLeave = () => setIsDragging(false);
    const handleDrop = (e) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files[0];
        handleFileSelect(file);
    };

    // ── Webcam ───────────────────────────────────────────────────────────────
    const startWebcam = async () => {
        try {
            const mobile = isMobile();
            const constraints = {
                video: {
                    facingMode: mobile ? { exact: 'environment' } : 'user',
                    width: { ideal: 640 },
                    height: { ideal: 480 },
                },
            };
            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            setWebcamStream(stream);
            setShowWebcam(true);

            // Wait for videoRef to be available
            setTimeout(() => {
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    videoRef.current.play();
                }
            }, 100);
        } catch (err) {
            // Fallback: try without exact facingMode
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { width: { ideal: 640 }, height: { ideal: 480 } },
                });
                setWebcamStream(stream);
                setShowWebcam(true);
                setTimeout(() => {
                    if (videoRef.current) {
                        videoRef.current.srcObject = stream;
                        videoRef.current.play();
                    }
                }, 100);
            } catch (fallbackErr) {
                toast({
                    title: 'Camera Unavailable',
                    description: 'Could not access the camera. Please use file upload instead.',
                    status: 'error',
                    duration: 4000,
                });
            }
        }
    };

    const stopWebcam = () => {
        if (webcamStream) {
            webcamStream.getTracks().forEach(t => t.stop());
            setWebcamStream(null);
        }
        setShowWebcam(false);
    };

    const capturePhoto = () => {
        if (!videoRef.current || !canvasRef.current) return;

        const video = videoRef.current;
        const canvas = canvasRef.current;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');

        // On front-facing camera (laptop), mirror the image
        if (!isMobile()) {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
        }

        ctx.drawImage(video, 0, 0);

        canvas.toBlob((blob) => {
            if (blob) {
                const file = new File([blob], `${studentId}_webcam.jpg`, { type: 'image/jpeg' });
                setPhotoFile(file);
                setPhotoPreview(URL.createObjectURL(blob));
                stopWebcam();
                onClose();
                toast({ title: 'Photo captured', description: 'It now appears on your ID card.', status: 'success', duration: 2500 });
            }
        }, 'image/jpeg', 0.92);
    };

    // ── Modal close (also stops the webcam if running) ───────────────────────
    const handleModalClose = () => {
        stopWebcam();
        onClose();
    };

    // ── Upload ───────────────────────────────────────────────────────────────
    const handleUpload = async () => {
        if (!photoFile) {
            toast({ title: 'No photo selected', description: 'Please select or capture a photo', status: 'warning', duration: 3000 });
            return;
        }

        setIsUploading(true);
        try {
            await photoPortalService.uploadPhoto(photoFile, dob, bloodGroup, portalToken);
            clearInterval(timerRef.current);
            setStep('success');
        } catch (error) {
            toast({
                title: 'Upload Failed',
                description: error.message,
                status: 'error',
                duration: 5000,
            });
        } finally {
            setIsUploading(false);
        }
    };

    // ── Render ────────────────────────────────────────────────────────────────
    return (
        <Box
            minH="100vh"
            bg="#f8fafc"
            position="relative"
            overflow="hidden"
        >

            {/* Header */}
            <Box
                bg="white"
                borderBottom="1px solid"
                borderColor="gray.200"
                px={{ base: 4, md: 8 }}
                py={4}
                shadow="sm"
            >
                <Flex maxW="800px" mx="auto" align="center" justify="space-between">
                    <HStack spacing={3}>
                        <Image
                            src="/Images/FLAME.png"
                            alt="FLAME Logo"
                            w="44px"
                            h="44px"
                            borderRadius="lg"
                        />
                        <Box>
                            <Text fontSize={{ base: 'md', md: 'lg' }} fontWeight="bold" color="gray.800" letterSpacing="tight">
                                FLAME University
                            </Text>
                            <Text fontSize="xs" color="gray.500">
                                Student Photo Portal
                            </Text>
                        </Box>
                    </HStack>

                    {step === 'upload' && (
                        <Button
                            size="sm"
                            variant="outline"
                            colorScheme="red"
                            onClick={handleLogout}
                            isLoading={isLoggingOut}
                        >
                            Logout
                        </Button>
                    )}
                </Flex>
            </Box>

            {/* Main Content */}
            <Flex justify="center" px={{ base: 4, md: 8 }} py={{ base: 6, md: 10 }}>
                <Box maxW="640px" w="full">

                    <StepIndicator currentStep={step} />

                    {/* ── STEP 1: Validate ────────────────────────────────── */}
                    {step === 'validate' && (
                        <VStack spacing={6} animation="fadeIn 0.5s ease">
                            <VStack spacing={2} textAlign="center">
                                <Image
                                    src="/Images/FLAME.png"
                                    alt="FLAME Logo"
                                    w="80px"
                                    h="80px"
                                    mb={2}
                                />
                                <Text fontSize={{ base: 'xl', md: '2xl' }} fontWeight="bold" color="gray.900">
                                    Upload Your Profile Photo
                                </Text>
                                <Text fontSize="sm" color="gray.600" maxW="400px">
                                    Enter your Student ID to get started. You'll be able to upload a photo and update your details.
                                </Text>
                            </VStack>

                            <Card
                                bg="white"
                                border="1px solid"
                                borderColor="gray.200"
                                borderRadius="2xl"
                                w="full"
                                shadow="xl"
                            >
                                <CardBody p={{ base: 6, md: 8 }}>
                                    <VStack spacing={5}>
                                        <FormControl>
                                            <FormLabel color="gray.700" fontWeight="semibold" fontSize="sm">
                                                Student ID (CvueNo)
                                            </FormLabel>
                                            <InputGroup size="lg">
                                                <InputLeftElement pointerEvents="none">
                                                    <IdentificationIcon className="h-5 w-5" style={{ color: '#718096' }} />
                                                </InputLeftElement>
                                                <Input
                                                    placeholder="e.g. 240951"
                                                    value={studentId}
                                                    onChange={e => setStudentId(e.target.value)}
                                                    onKeyDown={e => e.key === 'Enter' && handleValidate()}
                                                    bg="white"
                                                    border="1px solid"
                                                    borderColor="gray.300"
                                                    color="gray.800"
                                                    borderRadius="xl"
                                                    _hover={{ borderColor: 'blue.400' }}
                                                    _focus={{ borderColor: 'blue.500', boxShadow: '0 0 0 1px #3182ce' }}
                                                    _placeholder={{ color: 'gray.400' }}
                                                    type="number"
                                                />
                                            </InputGroup>
                                        </FormControl>

                                        <Button
                                            w="full"
                                            size="lg"
                                            bgGradient="linear(to-r, #1e3a8a, #2563EB)"
                                            color="white"
                                            borderRadius="xl"
                                            _hover={{ bgGradient: 'linear(to-r, #1e40af, #3b82f6)', transform: 'translateY(-1px)', shadow: 'xl' }}
                                            _active={{ transform: 'translateY(0)' }}
                                            transition="all 0.2s"
                                            onClick={handleValidate}
                                            isLoading={isValidating}
                                            loadingText="Verifying..."
                                            leftIcon={<ShieldCheckIcon className="h-5 w-5" />}
                                        >
                                            Verify Identity
                                        </Button>

                                        <HStack spacing={2} opacity={0.8}>
                                            <ShieldCheckIcon className="h-4 w-4" style={{ color: '#38a169' }} />
                                            <Text fontSize="xs" color="gray.500">
                                                Secure verification — your data is encrypted
                                            </Text>
                                        </HStack>
                                    </VStack>
                                </CardBody>
                            </Card>
                        </VStack>
                    )}

                    {/* ── STEP 2: Big ID Card + inline edit ──────────────── */}
                    {step === 'upload' && studentInfo && (
                        <VStack spacing={5} animation="fadeIn 0.5s ease">
                            <VStack spacing={1} textAlign="center">
                                <Text fontSize={{ base: 'lg', md: 'xl' }} fontWeight="bold" color="gray.900">
                                    Your Student ID Card
                                </Text>
                                <Text fontSize="xs" color="gray.500" maxW="420px">
                                    Tap the photo square to capture or upload a picture. Use the pencil icon to update your DOB and blood group.
                                </Text>
                            </VStack>

                            <IDCardDisplay
                                studentInfo={studentInfo}
                                photo={photoPreview || existingPhotoUrl}
                                dob={dob}
                                bloodGroup={bloodGroup}
                                editable
                                isEditing={isEditingDetails}
                                tempDob={tempDob}
                                tempBloodGroup={tempBloodGroup}
                                onStartEdit={handleStartEdit}
                                onSaveEdit={handleSaveEdit}
                                onCancelEdit={handleCancelEdit}
                                onTempDobChange={setTempDob}
                                onTempBloodGroupChange={setTempBloodGroup}
                                onPhotoClick={onOpen}
                            />

                            {!photoFile && !existingPhotoUrl && (
                                <Alert status="info" borderRadius="lg" fontSize="xs" maxW="640px">
                                    <AlertIcon />
                                    <AlertDescription>
                                        No photo on file yet — tap the photo square above to add one.
                                    </AlertDescription>
                                </Alert>
                            )}

                            <Button
                                w="full"
                                maxW="640px"
                                size="lg"
                                bgGradient="linear(to-r, #1e3a8a, #2563EB)"
                                color="white"
                                borderRadius="xl"
                                _hover={{ bgGradient: 'linear(to-r, #1e40af, #3b82f6)', transform: 'translateY(-1px)', shadow: 'xl' }}
                                _active={{ transform: 'translateY(0)' }}
                                _disabled={{ opacity: 0.5, cursor: 'not-allowed', transform: 'none' }}
                                transition="all 0.2s"
                                onClick={handleUpload}
                                isLoading={isUploading}
                                loadingText="Uploading..."
                                isDisabled={!photoFile}
                                leftIcon={<ArrowUpTrayIcon className="h-5 w-5" />}
                            >
                                Upload Photo & Save
                            </Button>
                        </VStack>
                    )}

                    {/* ── STEP 3: Success ─────────────────────────────────── */}
                    {step === 'success' && (
                        <VStack spacing={6} animation="fadeIn 0.5s ease" textAlign="center" py={{ base: 4, md: 6 }}>
                            <Box
                                p={4}
                                borderRadius="full"
                                bg="linear-gradient(135deg, rgba(34, 197, 94, 0.12), rgba(16, 185, 129, 0.06))"
                                border="2px solid rgba(34, 197, 94, 0.25)"
                            >
                                <CheckCircleIcon className="h-12 w-12" style={{ color: '#38a169' }} />
                            </Box>
                            <VStack spacing={1}>
                                <HStack spacing={2}>
                                    <SparklesIcon className="h-5 w-5" style={{ color: '#e0ac1c' }} />
                                    <Text fontSize={{ base: 'lg', md: 'xl' }} fontWeight="bold" color="gray.800">
                                        Your ID Card is Updated!
                                    </Text>
                                    <SparklesIcon className="h-5 w-5" style={{ color: '#e0ac1c' }} />
                                </HStack>
                                <Text fontSize="sm" color="gray.600" maxW="400px">
                                    Here's a preview of your new student ID. You can close this page now.
                                </Text>
                            </VStack>

                            <IDCardDisplay
                                studentInfo={studentInfo}
                                photo={photoPreview}
                                dob={dob}
                                bloodGroup={bloodGroup}
                                editable={false}
                            />

                            <HStack spacing={4} justify="center">
                                <Button
                                    variant="outline"
                                    borderColor="gray.300"
                                    color="gray.700"
                                    _hover={{ bg: 'gray.50', borderColor: 'blue.400' }}
                                    leftIcon={<ArrowPathIcon className="h-4 w-4" />}
                                    onClick={handleReset}
                                >
                                    Upload Another Photo
                                </Button>
                                <Button
                                    colorScheme="red"
                                    onClick={handleLogout}
                                    isLoading={isLoggingOut}
                                    loadingText="Logging out..."
                                >
                                    Logout & Finish
                                </Button>
                            </HStack>
                        </VStack>
                    )}
                </Box>
            </Flex>

            {/* ── Photo Capture / Upload Modal ─────────────────────────────── */}
            <Modal isOpen={isOpen} onClose={handleModalClose} isCentered size={{ base: 'full', sm: 'md' }}>
                <ModalOverlay />
                <ModalContent borderRadius={{ base: 0, sm: '2xl' }} mx={{ base: 0, sm: 4 }}>
                    <ModalHeader fontSize="md" color="gray.800">
                        {showWebcam ? 'Take a Photo' : 'Add Your Photo'}
                    </ModalHeader>
                    <ModalCloseButton />
                    <ModalBody pb={6}>
                        {showWebcam ? (
                            <Box position="relative" w="full" borderRadius="xl" overflow="hidden" border="2px solid rgba(59, 130, 246, 0.3)">
                                <video
                                    ref={videoRef}
                                    autoPlay
                                    playsInline
                                    muted
                                    style={{
                                        width: '100%',
                                        maxHeight: '400px',
                                        objectFit: 'cover',
                                        transform: isMobile() ? 'none' : 'scaleX(-1)',
                                    }}
                                />
                                <canvas ref={canvasRef} style={{ display: 'none' }} />

                                {/* Portrait guide overlay */}
                                <Box
                                    position="absolute"
                                    top="50%"
                                    left="50%"
                                    transform="translate(-50%, -50%)"
                                    w="160px"
                                    h="200px"
                                    border="2px dashed rgba(255,255,255,0.5)"
                                    borderRadius="xl"
                                    pointerEvents="none"
                                />

                                <HStack position="absolute" bottom={3} left="50%" transform="translateX(-50%)" spacing={3}>
                                    <Button
                                        size="md"
                                        colorScheme="blue"
                                        borderRadius="full"
                                        onClick={capturePhoto}
                                        leftIcon={<CameraIcon className="h-5 w-5" />}
                                    >
                                        Capture
                                    </Button>
                                    <IconButton
                                        icon={<XMarkIcon className="h-5 w-5" />}
                                        borderRadius="full"
                                        colorScheme="red"
                                        variant="solid"
                                        onClick={stopWebcam}
                                        aria-label="Close camera"
                                    />
                                </HStack>
                            </Box>
                        ) : (
                            <VStack spacing={4}>
                                <Box
                                    w="full"
                                    border="2px dashed"
                                    borderColor={isDragging ? 'blue.400' : 'gray.300'}
                                    borderRadius="xl"
                                    bg={isDragging ? 'blue.50' : 'gray.50'}
                                    py={10}
                                    px={4}
                                    textAlign="center"
                                    cursor="pointer"
                                    transition="all 0.2s"
                                    _hover={{ borderColor: 'blue.400', bg: 'gray.100' }}
                                    onDragOver={handleDragOver}
                                    onDragLeave={handleDragLeave}
                                    onDrop={handleDrop}
                                    onClick={() => fileInputRef.current?.click()}
                                >
                                    <VStack spacing={3}>
                                        <Box p={3} borderRadius="full" bg="blue.50">
                                            <ArrowUpTrayIcon className="h-8 w-8" style={{ color: '#2b6cb0' }} />
                                        </Box>
                                        <Text color="gray.700" fontSize="sm" fontWeight="medium">
                                            Drag & drop your photo here
                                        </Text>
                                        <Text color="gray.500" fontSize="xs">
                                            JPEG or PNG, max 5MB
                                        </Text>
                                    </VStack>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept="image/jpeg,image/png,image/jpg"
                                        style={{ display: 'none' }}
                                        onChange={e => handleFileSelect(e.target.files[0])}
                                    />
                                </Box>

                                <HStack spacing={3} w="full" justify="center">
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        borderColor="gray.300"
                                        color="gray.700"
                                        _hover={{ bg: 'gray.50', borderColor: 'blue.400' }}
                                        leftIcon={<ArrowUpTrayIcon className="h-4 w-4" />}
                                        onClick={() => fileInputRef.current?.click()}
                                    >
                                        Browse Files
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        borderColor="gray.300"
                                        color="gray.700"
                                        _hover={{ bg: 'gray.50', borderColor: 'blue.400' }}
                                        leftIcon={<CameraIcon className="h-4 w-4" />}
                                        onClick={startWebcam}
                                    >
                                        {isMobile() ? 'Take Photo' : 'Use Webcam'}
                                    </Button>
                                </HStack>
                            </VStack>
                        )}
                    </ModalBody>
                </ModalContent>
            </Modal>

            {/* Footer */}
            <Box
                position="fixed"
                bottom={0}
                left={0}
                right={0}
                py={3}
                textAlign="center"
                bg="rgba(15, 23, 42, 0.9)"
                backdropFilter="blur(8px)"
                borderTop="1px solid rgba(255,255,255,0.04)"
            >
                <Text fontSize="xs" color="gray.500">
                    © {new Date().getFullYear()} Academic Planning Office • Secure Photo Portal
                </Text>
            </Box>

            {/* CSS animation */}
            <style>{`
                @keyframes fadeIn {
                    from { opacity: 0; transform: translateY(10px); }
                    to { opacity: 1; transform: translateY(0); }
                }
                @keyframes pulseBadge {
                    0% { box-shadow: 0 0 0 0 rgba(30, 58, 138, 0.35); }
                    70% { box-shadow: 0 0 0 8px rgba(30, 58, 138, 0); }
                    100% { box-shadow: 0 0 0 0 rgba(30, 58, 138, 0); }
                }
                .camera-badge {
                    animation: pulseBadge 2.2s ease-out infinite;
                }
            `}</style>
        </Box>
    );
}