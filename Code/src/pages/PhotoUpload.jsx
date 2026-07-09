// src/pages/PhotoUpload.jsx
// Public Photo Upload Portal — accessible at /PhotoUpload without login.
// Students validate their ID, then upload a profile photo + update DOB/BloodGroup.
// Features: webcam capture (front cam on laptop, back cam on phone), drag-and-drop,
// live preview, 20-minute session timer, responsive mobile-first design.

import { useState, useEffect, useRef, useCallback } from 'react';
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
    Spinner,
    Badge,
    Image,
    FormControl,
    FormLabel,
    InputGroup,
    InputLeftElement,
    Alert,
    AlertIcon,
    AlertTitle,
    AlertDescription,
    IconButton,
    Tooltip,
    Progress,
} from '@chakra-ui/react';
import {
    CameraIcon,
    ArrowUpTrayIcon,
    CheckCircleIcon,
    ShieldCheckIcon,
    IdentificationIcon,
    ClockIcon,
    XMarkIcon,
    ArrowPathIcon,
    UserIcon,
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
        setTimeLeft(SESSION_DURATION);
        stopWebcam();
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
                    const photoBlob = await photoPortalService.fetchExistingPhoto(result.token);
                    const photoUrl = URL.createObjectURL(photoBlob);
                    setExistingPhotoUrl(photoUrl);
                } catch (photoErr) {
                    console.error("Failed to fetch existing photo:", photoErr);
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
            }
        }, 'image/jpeg', 0.92);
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
                    <HStack spacing={4}>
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

                        {/* Profile Avatar Circle */}
                        <Tooltip label={studentInfo ? `Logged in as ${studentInfo.student_name}` : "Not logged in"}>
                            <Flex
                                align="center"
                                justify="center"
                                w="40px"
                                h="40px"
                                borderRadius="full"
                                border="2px solid"
                                borderColor={studentInfo ? "blue.500" : "gray.300"}
                                overflow="hidden"
                                bg="gray.100"
                                cursor="pointer"
                                shadow="sm"
                                transition="all 0.2s"
                                _hover={{ transform: 'scale(1.05)', borderColor: studentInfo ? 'blue.600' : 'gray.400' }}
                            >
                                {photoPreview ? (
                                    <Image
                                        src={photoPreview}
                                        alt="Profile Preview"
                                        w="100%"
                                        h="100%"
                                        objectFit="cover"
                                    />
                                ) : existingPhotoUrl ? (
                                    <Image
                                        src={existingPhotoUrl}
                                        alt="Existing Profile"
                                        w="100%"
                                        h="100%"
                                        objectFit="cover"
                                    />
                                ) : studentInfo ? (
                                    <Flex
                                        w="100%"
                                        h="100%"
                                        align="center"
                                        justify="center"
                                        bg="blue.600"
                                        color="white"
                                        fontWeight="bold"
                                        fontSize="sm"
                                    >
                                        {getInitials(studentInfo.student_name)}
                                    </Flex>
                                ) : (
                                    <Icon as={UserIcon} className="h-5 w-5 text-gray-400" />
                                )}
                            </Flex>
                        </Tooltip>
                    </HStack>
                </Flex>
            </Box>

            {/* Main Content */}
            <Flex justify="center" px={{ base: 4, md: 8 }} py={{ base: 6, md: 10 }}>
                <Box maxW="600px" w="full">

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

                    {/* ── STEP 2: Upload Form ────────────────────────────── */}
                    {step === 'upload' && studentInfo && (
                        <VStack spacing={5} animation="fadeIn 0.5s ease">
                             {/* Student ID Card Redesign */}
                             <Card
                                 bg="white"
                                 border="1px solid"
                                 borderColor="gray.200"
                                 borderRadius="2xl"
                                 w="full"
                                 shadow="md"
                                 overflow="hidden"
                             >
                                 {/* ID Card Header Band */}
                                 <Box
                                     bgGradient="linear(to-r, #1e3a8a, #2563EB)"
                                     px={4}
                                     py={2}
                                     color="white"
                                     display="flex"
                                     alignItems="center"
                                     justifyContent="space-between"
                                 >
                                     <HStack spacing={2}>
                                         <Image
                                             src="/Images/FLAME.png"
                                             alt="FLAME Logo"
                                             w="18px"
                                             h="18px"
                                         />
                                         <Text fontSize="9px" fontWeight="bold" letterSpacing="wider">
                                             FLAME UNIVERSITY • STUDENT ID
                                         </Text>
                                     </HStack>
                                     <Badge colorScheme="green" fontSize="9px" borderRadius="full" px={2} py={0.5}>
                                         ✓ Verified
                                     </Badge>
                                 </Box>

                                 <CardBody p={0}>
                                     <Flex
                                         p={5}
                                         direction={{ base: 'column', sm: 'row' }}
                                         align="center"
                                         justify="start"
                                         gap={6}
                                     >
                                         {/* Left Column: ID Photo Box */}
                                         <Box
                                             w="110px"
                                             h="140px"
                                             borderRadius="lg"
                                             border="1px solid"
                                             borderColor="gray.200"
                                             bg="gray.50"
                                             overflow="hidden"
                                             position="relative"
                                             shadow="sm"
                                             display="flex"
                                             alignItems="center"
                                             justifyContent="center"
                                         >
                                             {photoPreview ? (
                                                 <Image
                                                     src={photoPreview}
                                                     alt="Student Photo Preview"
                                                     w="100%"
                                                     h="100%"
                                                     objectFit="cover"
                                                 />
                                             ) : existingPhotoUrl ? (
                                                 <Image
                                                     src={existingPhotoUrl}
                                                     alt="Current Student Photo"
                                                     w="100%"
                                                     h="100%"
                                                     objectFit="cover"
                                                 />
                                             ) : (
                                                 <VStack spacing={1}>
                                                     <Icon as={UserIcon} className="h-8 w-8 text-gray-300" style={{ color: '#cbd5e1' }} />
                                                     <Text fontSize="9px" fontWeight="medium" color="gray.400" textAlign="center">
                                                         No Photo on File
                                                     </Text>
                                                 </VStack>
                                             )}
                                         </Box>

                                         {/* Right Column: ID Details */}
                                         <VStack align="start" spacing={2.5} flex={1} w="full">
                                             <Text fontSize="md" fontWeight="bold" color="gray.800" pb={1} borderBottom="1px solid" borderColor="gray.100" w="full">
                                                 {studentInfo.student_name}
                                             </Text>
                                             <VStack align="stretch" spacing={1.5} w="full">
                                                 <HStack justify="space-between">
                                                     <Text fontSize="xs" fontWeight="semibold" color="gray.400">STUDENT ID</Text>
                                                     <Text fontSize="xs" fontWeight="medium" color="gray.700">{studentInfo.student_id}</Text>
                                                 </HStack>
                                                 <HStack justify="space-between">
                                                     <Text fontSize="xs" fontWeight="semibold" color="gray.400">EMAIL</Text>
                                                     <Text fontSize="xs" fontWeight="medium" color="gray.700" isTruncated maxW={{ base: '180px', sm: '220px' }}>
                                                         {studentInfo.email || 'N/A'}
                                                     </Text>
                                                 </HStack>
                                                 <HStack justify="space-between">
                                                     <Text fontSize="xs" fontWeight="semibold" color="gray.400">BATCH</Text>
                                                     <Text fontSize="xs" fontWeight="medium" color="gray.700">{studentInfo.batch || 'N/A'}</Text>
                                                 </HStack>
                                             </VStack>
                                         </VStack>
                                     </Flex>
                                 </CardBody>
                             </Card>

                            {/* Photo Upload Card */}
                            <Card
                                bg="white"
                                border="1px solid"
                                borderColor="gray.200"
                                borderRadius="2xl"
                                w="full"
                                shadow="md"
                            >
                                <CardBody p={{ base: 4, md: 6 }}>
                                    <VStack spacing={4}>
                                        <Text fontSize="sm" fontWeight="semibold" color="gray.550" alignSelf="start">
                                            PROFILE PHOTO
                                        </Text>

                                        {/* Webcam View */}
                                        {showWebcam && (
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
                                                    w="180px"
                                                    h="220px"
                                                    border="2px dashed rgba(255,255,255,0.5)"
                                                    borderRadius="xl"
                                                    pointerEvents="none"
                                                />

                                                <HStack position="absolute" bottom={3} left="50%" transform="translateX(-50%)" spacing={3}>
                                                    <Button
                                                        size="lg"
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
                                        )}

                                        {/* Photo Preview */}
                                        {photoPreview && !showWebcam && (
                                            <Box position="relative" w="full" maxW="300px" mx="auto">
                                                <Image
                                                    src={photoPreview}
                                                    alt="Photo preview"
                                                    borderRadius="xl"
                                                    objectFit="cover"
                                                    w="full"
                                                    maxH="350px"
                                                    border="2px solid rgba(34, 197, 94, 0.3)"
                                                />
                                                <IconButton
                                                    icon={<XMarkIcon className="h-4 w-4" />}
                                                    position="absolute"
                                                    top={2}
                                                    right={2}
                                                    size="sm"
                                                    borderRadius="full"
                                                    colorScheme="red"
                                                    onClick={() => { setPhotoFile(null); setPhotoPreview(null); }}
                                                    aria-label="Remove photo"
                                                />
                                            </Box>
                                        )}

                                        {/* Drop Zone (when no preview and no webcam) */}
                                        {!photoPreview && !showWebcam && (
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
                                        )}

                                        {/* Action buttons */}
                                        {!showWebcam && (
                                            <HStack spacing={3} w="full" flexWrap="wrap" justify="center">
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
                                        )}
                                    </VStack>
                                </CardBody>
                            </Card>

                            {/* Editable Fields Card */}
                            <Card
                                bg="white"
                                border="1px solid"
                                borderColor="gray.200"
                                borderRadius="2xl"
                                w="full"
                                shadow="md"
                            >
                                <CardBody p={{ base: 4, md: 6 }}>
                                    <VStack spacing={4}>
                                        <Text fontSize="sm" fontWeight="semibold" color="gray.500" alignSelf="start">
                                            UPDATE YOUR DETAILS
                                        </Text>

                                        <FormControl>
                                            <FormLabel fontSize="xs" color="gray.600">Date of Birth</FormLabel>
                                            <Input
                                                type="date"
                                                value={dob}
                                                onChange={e => setDob(e.target.value)}
                                                bg="white"
                                                border="1px solid"
                                                borderColor="gray.300"
                                                color="gray.800"
                                                borderRadius="lg"
                                                _hover={{ borderColor: 'blue.400' }}
                                                _focus={{ borderColor: 'blue.500', boxShadow: '0 0 0 1px #3182ce' }}
                                                size="md"
                                            />
                                        </FormControl>

                                        <FormControl>
                                            <FormLabel fontSize="xs" color="gray.600">Blood Group</FormLabel>
                                            <Select
                                                placeholder="Select blood group"
                                                value={bloodGroup}
                                                onChange={e => setBloodGroup(e.target.value)}
                                                bg="white"
                                                border="1px solid"
                                                borderColor="gray.300"
                                                color="gray.800"
                                                borderRadius="lg"
                                                _hover={{ borderColor: 'blue.400' }}
                                                _focus={{ borderColor: 'blue.500', boxShadow: '0 0 0 1px #3182ce' }}
                                                size="md"
                                            >
                                                {BLOOD_GROUPS.map(bg => (
                                                    <option key={bg} value={bg}>{bg}</option>
                                                ))}
                                            </Select>
                                        </FormControl>
                                    </VStack>
                                </CardBody>
                            </Card>

                            {/* Submit Button */}
                            <Button
                                w="full"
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

                            {/* Session progress bar */}
                            <Box w="full" display="none">
                                <Progress
                                    value={(timeLeft / SESSION_DURATION) * 100}
                                    size="xs"
                                    borderRadius="full"
                                    colorScheme={timeLeft < 120 ? 'red' : timeLeft < 300 ? 'yellow' : 'blue'}
                                    bg="gray.100"
                                />
                            </Box>
                        </VStack>
                    )}

                    {/* ── STEP 3: Success ─────────────────────────────────── */}
                    {step === 'success' && (
                        <VStack spacing={6} animation="fadeIn 0.5s ease" textAlign="center" py={10}>
                            <Box
                                p={5}
                                borderRadius="full"
                                bg="linear-gradient(135deg, rgba(34, 197, 94, 0.1), rgba(16, 185, 129, 0.05))"
                                border="2px solid rgba(34, 197, 94, 0.2)"
                            >
                                <CheckCircleIcon className="h-16 w-16" style={{ color: '#38a169' }} />
                            </Box>
                            <VStack spacing={2}>
                                <Text fontSize={{ base: 'xl', md: '2xl' }} fontWeight="bold" color="gray.800">
                                    Photo Uploaded Successfully!
                                </Text>
                                <Text fontSize="sm" color="gray.600" maxW="400px">
                                    Your profile photo has been saved and will appear on your student ID card. You can close this page now.
                                </Text>
                            </VStack>

                            {photoPreview && (
                                <Image
                                    src={photoPreview}
                                    alt="Uploaded photo"
                                    borderRadius="2xl"
                                    objectFit="cover"
                                    maxW="200px"
                                    maxH="250px"
                                    border="3px solid rgba(34, 197, 94, 0.2)"
                                    shadow="xl"
                                />
                            )}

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
                        </VStack>
                    )}
                </Box>
            </Flex>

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
            `}</style>
        </Box>
    );
}
