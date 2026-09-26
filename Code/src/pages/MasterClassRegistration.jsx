// Code/src/pages/MasterClassRegistration.jsx
//
// Public Sports MasterClass Registration Portal
// Accessible at /MasterClassRegistration without login.
// Mobile-first design per §3.8: single-column layout, >=44px touch targets,
// numeric keypads (inputMode="numeric"), sticky bottom action bar, UPI deep link,
// live 12-digit UTR validation, multi-event selection with smart course mapping,
// and sessionStorage state persistence.

import React, { useState, useEffect, useMemo, useCallback } from 'react';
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
  FormHelperText,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Circle,
  Divider,
  Spinner,
  Checkbox,
  Tooltip,
} from '@chakra-ui/react';
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  CalendarDaysIcon,
  ClockIcon,
  MapPinIcon,
  ArrowRightIcon,
  ArrowLeftIcon,
  CheckIcon,
  ArrowPathIcon,
  QrCodeIcon,
  SparklesIcon,
  InformationCircleIcon,
  ShieldCheckIcon,
  DocumentCheckIcon,
  ClipboardDocumentIcon,
} from '@heroicons/react/24/outline';
import masterClassPortalService from '../services/masterClassPortalService';

// ─── Session Storage Key ─────────────────────────────────────────────────────
const STORAGE_KEY = 'sports_masterclass_registration_session_v1';

// ─── Helpers ─────────────────────────────────────────────────────────────────
function formatDate(dateStr) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

function formatTime(timeStr) {
  if (!timeStr) return '';
  // If time is "16:00:00" or "16:00"
  const parts = timeStr.split(':');
  if (parts.length >= 2) {
    const h = parseInt(parts[0], 10);
    const m = parts[1];
    const ampm = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 || 12;
    return `${displayH}:${m} ${ampm}`;
  }
  return timeStr;
}

// ─── Step Indicator Component ────────────────────────────────────────────────
function StepIndicator({ currentStep }) {
  const steps = [
    { key: 1, label: 'Verify ID' },
    { key: 2, label: 'Select Events' },
    { key: 3, label: 'Upload Payment Screenshot' },
    { key: 4, label: 'Done' },
  ];

  return (
    <HStack spacing={0} w="full" maxW="380px" mx="auto" mb={{ base: 4, md: 6 }} px={2}>
      {steps.map((s, idx) => (
        <React.Fragment key={s.key}>
          <VStack spacing={1} flex="0 0 auto">
            <Circle
              size="32px"
              bg={s.key <= currentStep ? 'linear-gradient(135deg, #1e3a8a, #2563EB)' : 'gray.100'}
              color={s.key <= currentStep ? 'white' : 'gray.400'}
              fontWeight="bold"
              fontSize="xs"
              border={s.key === currentStep ? '2px solid #f2c14e' : 'none'}
              boxShadow={s.key === currentStep ? '0 0 10px rgba(242, 193, 78, 0.4)' : 'none'}
              transition="all 0.25s ease"
            >
              {s.key < currentStep ? <CheckIcon className="h-4 w-4 stroke-[2.5]" /> : s.key}
            </Circle>
            <Text
              fontSize="10px"
              fontWeight={s.key === currentStep ? 'bold' : 'medium'}
              color={s.key <= currentStep ? 'gray.800' : 'gray.400'}
              textAlign="center"
              whiteSpace="nowrap"
            >
              {s.label}
            </Text>
          </VStack>
          {idx < steps.length - 1 && (
            <Box
              flex={1}
              h="2px"
              bg={s.key < currentStep ? '#2563EB' : 'gray.200'}
              mx={1.5}
              mt="-16px"
              transition="all 0.25s ease"
            />
          )}
        </React.Fragment>
      ))}
    </HStack>
  );
}

// ─── Main Public Component ───────────────────────────────────────────────────
export default function MasterClassRegistration() {
  const toast = useToast();

  // ── Initial State & Status ─────────────────────────────────────────────────
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [portalStatus, setPortalStatus] = useState(null);

  // Form Steps: 1: Verify ID, 2: Select Events, 3: Pay, 4: Done
  const [step, setStep] = useState(1);

  // Step 1: Student Lookup
  const [stuNumInput, setStuNumInput] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [studentData, setStudentData] = useState(null);

  // Step 2: Event & Course Selection
  // selectedEvents: Array of event_uid strings
  const [selectedEventUids, setSelectedEventUids] = useState([]);
  // courseSelections: Map of event_uid -> boosted_sport_course
  const [courseSelections, setCourseSelections] = useState({});

  // Step 3: QR Code, Screenshot Upload & Payment
  const [activeQr, setActiveQr] = useState(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submissionProgress, setSubmissionProgress] = useState('');
  // Screenshot quality gate
  const [screenshotFile, setScreenshotFile] = useState(null);
  const [screenshotRef, setScreenshotRef] = useState('');
  const [qualityCheckStatus, setQualityCheckStatus] = useState('idle'); // idle | checking | passed | failed
  const [qualityFailReasons, setQualityFailReasons] = useState([]);

  // Step 4: Completed Registrations
  const [completedRegistrations, setCompletedRegistrations] = useState([]);

  // ── Session Storage Sync ───────────────────────────────────────────────────
  // Restore state on initial mount
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.stuNumInput) setStuNumInput(parsed.stuNumInput);
        if (parsed.studentData) setStudentData(parsed.studentData);
        if (parsed.selectedEventUids) setSelectedEventUids(parsed.selectedEventUids);
        if (parsed.courseSelections) setCourseSelections(parsed.courseSelections);
        if (parsed.step && parsed.step > 1 && parsed.step < 4) setStep(parsed.step);
      }
    } catch (e) {
      console.warn('Could not restore session storage:', e);
    }
  }, []);

  // Save state on changes
  useEffect(() => {
    try {
      const payload = {
        step,
        stuNumInput,
        studentData,
        selectedEventUids,
        courseSelections,
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {
      // Ignore storage quota errors
    }
  }, [step, stuNumInput, studentData, selectedEventUids, courseSelections]);

  // ── Fetch Status On Load ───────────────────────────────────────────────────
  const fetchStatus = useCallback(async () => {
    setCheckingStatus(true);
    try {
      const status = await masterClassPortalService.getStatus();
      setPortalStatus(status);
    } catch (err) {
      toast({
        title: 'Error checking registration status',
        description: err.message || 'Unable to connect to registration service',
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
      setPortalStatus({ is_open: false });
    } finally {
      setCheckingStatus(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  // ── Fetch Active QR ────────────────────────────────────────────────────────
  const fetchActiveQr = useCallback(async () => {
    setQrLoading(true);
    try {
      const qr = await masterClassPortalService.getActiveQr();
      setActiveQr(qr);
    } catch (err) {
      toast({
        title: 'Failed to load payment QR code',
        description: err.message || 'Please refresh to try again',
        status: 'warning',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setQrLoading(false);
    }
  }, [toast]);

  // When reaching step 3, fetch QR code
  useEffect(() => {
    if (step === 3 && !activeQr) {
      fetchActiveQr();
    }
  }, [step, activeQr, fetchActiveQr]);

  // ── Step 1 Handler: Lookup Student ─────────────────────────────────────────
  const handleLookup = async (e) => {
    if (e) e.preventDefault();
    const cleanId = stuNumInput.trim();
    if (!cleanId) {
      toast({
        title: 'Student ID Required',
        description: 'Please enter your Student ID',
        status: 'warning',
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    setLookupLoading(true);
    try {
      const data = await masterClassPortalService.lookupStudent(cleanId);
      setStudentData(data);

      if (!data.eligible_courses || data.eligible_courses.length === 0) {
        toast({
          title: 'No Eligible Sports Courses',
          description: 'You do not have an active Sports course registration this term.',
          status: 'error',
          duration: 6000,
          isClosable: true,
        });
        return;
      }

      // Initialize course selections with smart defaults
      const initialSelections = {};
      const singleCourse = data.eligible_courses.length === 1 ? data.eligible_courses[0].sports_course : null;
      const defaultCourse = singleCourse || data.suggested_default_course || data.eligible_courses[0].sports_course;

      if (data.open_events && data.open_events.length > 0) {
        data.open_events.forEach(ev => {
          initialSelections[ev.event_uid] = defaultCourse;
        });
      }
      setCourseSelections(initialSelections);

      setStep(2);
    } catch (err) {
      toast({
        title: 'Lookup Failed',
        description: err.message || 'Student not found or registration error',
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setLookupLoading(false);
    }
  };

  // ── Step 2 Handlers: Event & Course Selection ──────────────────────────────
  const toggleEventSelection = (eventUid) => {
    setSelectedEventUids(prev => {
      if (prev.includes(eventUid)) {
        return prev.filter(id => id !== eventUid);
      } else {
        return [...prev, eventUid];
      }
    });
  };

  const handleCourseChange = (eventUid, course) => {
    setCourseSelections(prev => ({
      ...prev,
      [eventUid]: course,
    }));
  };

  const handleProceedToPayment = () => {
    if (selectedEventUids.length === 0) {
      toast({
        title: 'No Event Selected',
        description: 'Please select at least one MasterClass event to continue.',
        status: 'warning',
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    // Verify all selected events have a course selected
    for (const uid of selectedEventUids) {
      if (!courseSelections[uid]) {
        toast({
          title: 'Course Selection Incomplete',
          description: 'Please pick which sports course you want to boost for each selected event.',
          status: 'warning',
          duration: 3000,
          isClosable: true,
        });
        return;
      }
    }

    setStep(3);
  };

  // ── Step 3: Screenshot Upload Handler ─────────────────────────────────────
  const handleScreenshotChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScreenshotFile(file);
    setScreenshotRef('');
    setQualityCheckStatus('checking');
    setQualityFailReasons([]);
    const formData = new FormData();
    formData.append('screenshot', file);
    try {
      const result = await masterClassPortalService.uploadScreenshot(formData);
      setScreenshotRef(result.screenshot_ref);
      setQualityCheckStatus('passed');
    } catch (err) {
      setQualityCheckStatus('failed');
      if (err.reasons && err.reasons.length > 0) {
        setQualityFailReasons(err.reasons);
      } else {
        setQualityFailReasons([err.message || 'Quality check failed. Please retake the screenshot.']);
      }
    }
  };

  const currentFeePerEvent = useMemo(() => {
    if (!portalStatus?.current_fee) return 200;
    return parseFloat(portalStatus.current_fee);
  }, [portalStatus]);

  const totalFee = useMemo(() => {
    return selectedEventUids.length * currentFeePerEvent;
  }, [selectedEventUids, currentFeePerEvent]);

  // Deep Link for UPI App
  const upiDeepLink = useMemo(() => {
    if (!activeQr?.upi_vpa) return '';
    const pa = encodeURIComponent(activeQr.upi_vpa);
    const pn = encodeURIComponent(activeQr.account_holder_name || 'FLAME Sports MasterClass');
    const am = encodeURIComponent(totalFee.toFixed(2));
    const tn = encodeURIComponent(`MasterClass Attendance Boost - ${studentData?.stu_num || ''}`);
    return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tn=${tn}`;
  }, [activeQr, totalFee, studentData]);

  // ── Step 3 Handler: Submit Registration ────────────────────────────────────
  const handleFinalSubmit = async () => {
    if (qualityCheckStatus !== 'passed' || !screenshotRef) {
      toast({
        title: 'Screenshot Required',
        description: 'Please upload your UPI payment screenshot and wait for it to pass the quality check.',
        status: 'warning',
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    if (!activeQr?.id) {
      toast({
        title: 'Missing QR Code',
        description: 'Please wait for payment details to load before submitting.',
        status: 'warning',
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    setSubmitting(true);
    const results = [];

    try {
      for (let i = 0; i < selectedEventUids.length; i++) {
        const eventUid = selectedEventUids[i];
        const boostedCourse = courseSelections[eventUid];
        setSubmissionProgress(`Registering event ${i + 1} of ${selectedEventUids.length}...`);

        const payload = {
          stu_num: studentData.stu_num,
          event_uid: eventUid,
          boosted_sport_course: boostedCourse,
          screenshot_ref: screenshotRef,
          qr_code_id: activeQr.id,
        };

        const res = await masterClassPortalService.registerForEvent(payload);
        results.push(res);
      }

      setCompletedRegistrations(results);
      sessionStorage.removeItem(STORAGE_KEY);
      setStep(4);
      toast({
        title: 'Registration Successful!',
        description: `Successfully registered for ${results.length} MasterClass event(s).`,
        status: 'success',
        duration: 5000,
        isClosable: true,
      });
    } catch (err) {
      // Check for QR_STALE
      if (err.code === 'QR_STALE' && err.new_qr) {
        setActiveQr(err.new_qr);
        toast({
          title: 'QR Code Expired / Refreshed',
          description: 'The active payment account was updated. Please review the new QR code and submit.',
          status: 'warning',
          duration: 6000,
          isClosable: true,
        });
      } else {
        toast({
          title: 'Registration Failed',
          description: err.message || 'Could not complete registration. Please check your details.',
          status: 'error',
          duration: 6000,
          isClosable: true,
        });
      }
    } finally {
      setSubmitting(false);
      setSubmissionProgress('');
    }
  };

  // ── Reset to Start ─────────────────────────────────────────────────────────
  const handleReset = () => {
    sessionStorage.removeItem(STORAGE_KEY);
    setStuNumInput('');
    setStudentData(null);
    setSelectedEventUids([]);
    setCourseSelections({});
    setScreenshotFile(null);
    setScreenshotRef('');
    setQualityCheckStatus('idle');
    setQualityFailReasons([]);
    setCompletedRegistrations([]);
    setStep(1);
    fetchStatus();
  };

  // ── Render: Loading Status ─────────────────────────────────────────────────
  if (checkingStatus) {
    return (
      <Flex minH="100vh" align="center" justify="center" bg="gray.50" px={4}>
        <VStack spacing={4}>
          <Spinner size="xl" thickness="4px" speed="0.65s" color="#2563EB" />
          <Text fontSize="sm" color="gray.600" fontWeight="medium">
            Checking MasterClass portal availability...
          </Text>
        </VStack>
      </Flex>
    );
  }

  // ── Render: Closed Window State ───────────────────────────────────────────
  if (portalStatus && !portalStatus.is_open) {
    return (
      <Box minH="100vh" bg="#f8fafc" py={{ base: 8, md: 12 }} px={4}>
        <Box maxW="540px" mx="auto">
          {/* Header Branding */}
          <VStack spacing={2} mb={6} textAlign="center">
            <Image src="/Images/FLAME.png" alt="FLAME Logo" w="54px" h="54px" fallback={<Box />} />
            <Text fontSize="xl" fontWeight="black" color="gray.800" letterSpacing="tight">
              FLAME UNIVERSITY
            </Text>
            <Badge bg="#1e3a8a" color="#f2c14e" px={3} py={1} borderRadius="full" fontSize="xs" fontWeight="bold">
              SPORTS MASTERCLASS
            </Badge>
          </VStack>

          {/* Closed Notice Card */}
          <Card
            borderRadius="2xl"
            border="2px solid"
            borderColor="gray.200"
            boxShadow="0 10px 25px -5px rgba(0, 0, 0, 0.05)"
            bg="white"
            overflow="hidden"
          >
            <Box bg="linear-gradient(135deg, #1e3a8a, #2563EB)" p={6} color="white" textAlign="center">
              <Circle size="54px" bg="whiteAlpha.200" mx="auto" mb={3}>
                <ClockIcon className="h-7 w-7 text-yellow-300" />
              </Circle>
              <Text fontSize="lg" fontWeight="bold">
                Registration Currently Closed
              </Text>
              <Text fontSize="xs" color="blue.100" mt={1}>
                The MasterClass student registration window is not currently open.
              </Text>
            </Box>

            <CardBody p={{ base: 6, md: 8 }}>
              <VStack spacing={5} align="stretch">
                {portalStatus.opens_at && (
                  <Box p={4} bg="blue.50" borderRadius="xl" border="1px solid" borderColor="blue.100">
                    <HStack spacing={3} align="flex-start">
                      <CalendarDaysIcon className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
                      <Box>
                        <Text fontSize="xs" fontWeight="bold" color="blue.900" textTransform="uppercase">
                          Registration Schedule
                        </Text>
                        <Text fontSize="sm" color="blue.800" mt={0.5}>
                          Opens: <strong>{formatDate(portalStatus.opens_at)}</strong>
                        </Text>
                        <Text fontSize="sm" color="blue.800">
                          Closes: <strong>{formatDate(portalStatus.closes_at)}</strong>
                        </Text>
                      </Box>
                    </HStack>
                  </Box>
                )}

                <Text fontSize="sm" color="gray.600" textAlign="center" lineHeight="tall">
                  Registration will become available during the scheduled window above. If you require immediate access for an emergency registration, please contact your sports coach or academic coordinator.
                </Text>

                <Button
                  leftIcon={<ArrowPathIcon className="h-4 w-4" />}
                  colorScheme="blue"
                  variant="outline"
                  onClick={fetchStatus}
                  h="48px"
                  borderRadius="xl"
                  fontWeight="bold"
                >
                  Check Availability Again
                </Button>
              </VStack>
            </CardBody>
          </Card>
        </Box>
      </Box>
    );
  }

  // ── Render: Active Portal ──────────────────────────────────────────────────
  return (
    <Box minH="100vh" bg="#f8fafc" pb={{ base: 28, md: 20 }}>
      {/* Top Banner Branding */}
      <Box
        bg="linear-gradient(135deg, #1e3a8a 0%, #1e40af 50%, #2563EB 100%)"
        color="white"
        pt={{ base: 6, md: 8 }}
        pb={{ base: 8, md: 10 }}
        px={4}
        borderBottom="4px solid"
        borderBottomColor="#f2c14e"
        boxShadow="0 4px 20px rgba(30, 58, 138, 0.15)"
      >
        <Box maxW="580px" mx="auto" textAlign="center">
          <HStack justify="center" spacing={3} mb={2}>
            <Box
              bg="white"
              boxSize="44px"
              borderRadius="md"
              display="flex"
              alignItems="center"
              justifyContent="center"
              p={1}
              boxShadow="sm"
            >
              <Image src="/Images/FLAME.png" alt="FLAME Logo" maxW="100%" maxH="100%" objectFit="contain" fallback={<Box />} />
            </Box>
            <Text fontSize="lg" fontWeight="black" letterSpacing="tight">
              FLAME UNIVERSITY
            </Text>
          </HStack>

          <HStack justify="center" spacing={2} mb={2}>
            <Badge bg="#f2c14e" color="blue.950" px={2.5} py={0.5} borderRadius="full" fontSize="9px" fontWeight="extrabold">
              SPORTS ATTENDANCE BOOST
            </Badge>
            {portalStatus?.emergency_override_active && (
              <Badge bg="red.500" color="white" px={2.5} py={0.5} borderRadius="full" fontSize="9px" fontWeight="extrabold">
                EMERGENCY WINDOW (₹{currentFeePerEvent})
              </Badge>
            )}
          </HStack>

          <Text fontSize={{ base: 'xl', md: '2xl' }} fontWeight="extrabold" lineHeight="tight">
            Sports MasterClass Registration
          </Text>
          <Text fontSize="xs" color="blue.100" mt={1}>
            Earn +10% attendance boost per event for your chosen sports course
          </Text>
        </Box>
      </Box>

      {/* Main Content Area */}
      <Box maxW="580px" mx="auto" px={{ base: 4, sm: 6 }} mt={-5}>
        <Card
          borderRadius="2xl"
          border="1px solid"
          borderColor="gray.100"
          boxShadow="0 10px 30px rgba(0, 0, 0, 0.08)"
          bg="white"
          overflow="hidden"
          p={{ base: 4, sm: 6 }}
        >
          {/* Step Indicator */}
          <StepIndicator currentStep={step} />

          {/* ═════════════════════════════════════════════════════════════════ */}
          {/* STEP 1: VERIFY ID                                                */}
          {/* ═════════════════════════════════════════════════════════════════ */}
          {step === 1 && (
            <VStack spacing={5} align="stretch">
              <Box textAlign="center" pt={1}>
                <Text fontSize="md" fontWeight="bold" color="gray.800">
                  Enter Your Student ID
                </Text>
                <Text fontSize="xs" color="gray.500" mt={0.5}>
                  We will check your active sports courses and attendance status
                </Text>
              </Box>

              <form onSubmit={handleLookup}>
                <VStack spacing={4} align="stretch">
                  <FormControl isRequired>
                    <FormLabel fontSize="xs" fontWeight="bold" color="gray.700">
                      Student ID (stu_num)
                    </FormLabel>
                    <InputGroup size="lg">
                      <InputLeftElement pointerEvents="none">
                        <Icon as={ShieldCheckIcon} className="h-5 w-5 text-gray-400" />
                      </InputLeftElement>
                      <Input
                        value={stuNumInput}
                        onChange={(e) => setStuNumInput(e.target.value)}
                        placeholder="e.g. 260..."
                        inputMode="numeric"
                        pattern="[0-9]*"
                        borderRadius="xl"
                        fontSize="md"
                        fontWeight="semibold"
                        letterSpacing="wide"
                        borderColor="gray.300"
                        _focus={{ borderColor: '#2563EB', boxShadow: '0 0 0 1px #2563EB' }}
                        autoFocus
                      />
                    </InputGroup>
                    <FormHelperText fontSize="11px" color="gray.500">
                      Enter numbers only. Located on your FLAME ID card.
                    </FormHelperText>
                  </FormControl>

                  {/* Informational Card */}
                  <Box p={3.5} bg="blue.50" borderRadius="xl" border="1px solid" borderColor="blue.100">
                    <HStack spacing={2.5} align="flex-start">
                      <InformationCircleIcon className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
                      <Text fontSize="xs" color="blue.900" lineHeight="base">
                        Attending an approved MasterClass awards a <strong>+10% boost</strong> for one sports course. If your current attendance is below 75%, this boost helps fulfill your sports requirement.
                      </Text>
                    </HStack>
                  </Box>

                  <Button
                    type="submit"
                    colorScheme="blue"
                    size="lg"
                    h="50px"
                    borderRadius="xl"
                    fontWeight="bold"
                    fontSize="sm"
                    bg="linear-gradient(135deg, #1e3a8a, #2563EB)"
                    _hover={{ bg: '#1d4ed8' }}
                    rightIcon={<ArrowRightIcon className="h-4 w-4" />}
                    isLoading={lookupLoading}
                    loadingText="Checking Eligibility..."
                  >
                    Verify & View Available Events
                  </Button>
                </VStack>
              </form>
            </VStack>
          )}

          {/* ═════════════════════════════════════════════════════════════════ */}
          {/* STEP 2: SELECT EVENTS & COURSE                                   */}
          {/* ═════════════════════════════════════════════════════════════════ */}
          {step === 2 && studentData && (
            <VStack spacing={5} align="stretch">
              {/* Student Info Card */}
              <Box
                p={4}
                bg="linear-gradient(135deg, #f8fafc, #f1f5f9)"
                borderRadius="xl"
                border="1px solid"
                borderColor="gray.200"
              >
                <Flex justify="space-between" align="center">
                  <Box>
                    <Text fontSize="sm" fontWeight="extrabold" color="gray.900">
                      {studentData.student_name}
                    </Text>
                    <HStack spacing={2} mt={0.5}>
                      <Badge bg="white" color="gray.700" border="1px solid" borderColor="gray.200" fontSize="10px">
                        ID: {studentData.stu_num}
                      </Badge>
                      {studentData.batch && (
                        <Badge colorScheme="blue" fontSize="10px">
                          {studentData.batch}
                        </Badge>
                      )}
                    </HStack>
                  </Box>
                  <Button
                    size="xs"
                    variant="ghost"
                    color="gray.500"
                    onClick={() => setStep(1)}
                  >
                    Change ID
                  </Button>
                </Flex>
              </Box>

              {/* Event Selection Section */}
              <Box>
                <Flex justify="space-between" align="center" mb={2}>
                  <Text fontSize="xs" fontWeight="bold" color="gray.700" textTransform="uppercase" letterSpacing="wide">
                    Available MasterClass Events ({studentData.open_events?.length || 0})
                  </Text>
                  <Text fontSize="11px" color="blue.600" fontWeight="medium">
                    Multi-selection allowed
                  </Text>
                </Flex>

                {(!studentData.open_events || studentData.open_events.length === 0) ? (
                  <Alert status="info" borderRadius="xl" fontSize="xs">
                    <AlertIcon />
                    No open MasterClass events are currently scheduled.
                  </Alert>
                ) : (
                  <VStack spacing={3} align="stretch">
                    {studentData.open_events.map(ev => {
                      const isAlreadyReg = studentData.already_registered?.some(r => r.event_uid === ev.event_uid);
                      const isSelected = selectedEventUids.includes(ev.event_uid);
                      const currentSelectedCourse = courseSelections[ev.event_uid];

                      // Check if chosen course has >= 75%
                      const matchedCourseObj = studentData.eligible_courses?.find(c => c.sports_course === currentSelectedCourse);
                      const isHighAttendance = (matchedCourseObj?.attendance_pct || 0) >= 75;

                      // Check if course is already boosted elsewhere
                      const alreadyUsedElsewhere = studentData.already_registered?.some(
                        r => r.boosted_sport_course === currentSelectedCourse && r.event_uid !== ev.event_uid
                      );

                      return (
                        <Box
                          key={ev.event_uid}
                          p={4}
                          borderRadius="xl"
                          border="2px solid"
                          borderColor={isAlreadyReg ? 'gray.200' : isSelected ? '#2563EB' : 'gray.200'}
                          bg={isAlreadyReg ? 'gray.50' : isSelected ? 'blue.50' : 'white'}
                          transition="all 0.2s ease"
                          cursor={isAlreadyReg ? 'not-allowed' : 'pointer'}
                          onClick={() => {
                            if (!isAlreadyReg) toggleEventSelection(ev.event_uid);
                          }}
                        >
                          <Flex justify="space-between" align="flex-start">
                            <HStack spacing={3} align="flex-start">
                              <Checkbox
                                isChecked={isSelected}
                                isDisabled={isAlreadyReg}
                                size="lg"
                                colorScheme="blue"
                                mt={0.5}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  if (!isAlreadyReg) toggleEventSelection(ev.event_uid);
                                }}
                              />
                              <Box>
                                <HStack spacing={2} wrap="wrap" mb={1}>
                                  <Badge colorScheme="blue" fontSize="10px" fontWeight="bold">
                                    {ev.event_uid}
                                  </Badge>
                                  <Badge bg="#f2c14e" color="blue.950" fontSize="10px" fontWeight="extrabold">
                                    +{ev.boost_percentage || 10}% Boost
                                  </Badge>
                                  {isAlreadyReg && (
                                    <Badge colorScheme="green" fontSize="10px">
                                      Already Registered
                                    </Badge>
                                  )}
                                </HStack>

                                <Text fontSize="sm" fontWeight="bold" color="gray.900">
                                  {ev.event_name}
                                </Text>

                                <HStack spacing={3} mt={1} color="gray.600" fontSize="xs" wrap="wrap">
                                  <HStack spacing={1}>
                                    <CalendarDaysIcon className="h-3.5 w-3.5 text-gray-400" />
                                    <Text>{formatDate(ev.event_date)}</Text>
                                  </HStack>
                                  <HStack spacing={1}>
                                    <ClockIcon className="h-3.5 w-3.5 text-gray-400" />
                                    <Text>{formatTime(ev.start_time)} - {formatTime(ev.end_time)}</Text>
                                  </HStack>
                                  {ev.venue && (
                                    <HStack spacing={1}>
                                      <MapPinIcon className="h-3.5 w-3.5 text-gray-400" />
                                      <Text>{ev.venue}</Text>
                                    </HStack>
                                  )}
                                </HStack>
                              </Box>
                            </HStack>
                          </Flex>

                          {/* Course Selection when event is selected */}
                          {isSelected && !isAlreadyReg && (
                            <Box mt={3} pt={3} borderTop="1px dashed" borderColor="blue.200" onClick={(e) => e.stopPropagation()}>
                              {studentData.eligible_courses.length === 1 ? (
                                <Box p={2.5} bg="white" borderRadius="lg" border="1px solid" borderColor="blue.100">
                                  <Text fontSize="11px" color="gray.500">
                                    Attendance boost will be applied to:
                                  </Text>
                                  <Text fontSize="xs" fontWeight="bold" color="blue.800">
                                    {studentData.eligible_courses[0].sports_course}
                                  </Text>
                                  <Text fontSize="10px" color="gray.500">
                                    Current Attendance: <strong>{studentData.eligible_courses[0].attendance_pct}%</strong>
                                  </Text>
                                </Box>
                              ) : (
                                <VStack spacing={2} align="stretch">
                                  <FormControl>
                                    <FormLabel fontSize="xs" fontWeight="bold" color="gray.700" mb={1}>
                                      Choose Course to Boost:
                                    </FormLabel>
                                    <Select
                                      size="sm"
                                      borderRadius="lg"
                                      bg="white"
                                      value={currentSelectedCourse || ''}
                                      onChange={(e) => handleCourseChange(ev.event_uid, e.target.value)}
                                    >
                                      {studentData.eligible_courses.map(c => (
                                        <option key={c.sports_course} value={c.sports_course}>
                                          {c.sports_course} ({c.attendance_pct}% attendance)
                                        </option>
                                      ))}
                                    </Select>
                                  </FormControl>

                                  {/* Soft notice if >= 75% */}
                                  {isHighAttendance && (
                                    <Alert status="info" size="sm" borderRadius="md" py={1.5} px={2.5}>
                                      <AlertIcon boxSize="12px" />
                                      <AlertDescription fontSize="10px">
                                        Your attendance is already {matchedCourseObj?.attendance_pct}%. Attending this MasterClass is optional and gives no additional required benefit.
                                      </AlertDescription>
                                    </Alert>
                                  )}

                                  {/* Stacking warning if course chosen elsewhere */}
                                  {alreadyUsedElsewhere && (
                                    <Alert status="warning" size="sm" borderRadius="md" py={1.5} px={2.5}>
                                      <AlertIcon boxSize="12px" />
                                      <AlertDescription fontSize="10px">
                                        You have already applied a boost to this course in another event. Choosing it again will stack another +10% on the same course.
                                      </AlertDescription>
                                    </Alert>
                                  )}
                                </VStack>
                              )}
                            </Box>
                          )}
                        </Box>
                      );
                    })}
                  </VStack>
                )}
              </Box>

              {/* Action Buttons */}
              <HStack spacing={3} pt={2}>
                <Button
                  variant="outline"
                  onClick={() => setStep(1)}
                  h="48px"
                  borderRadius="xl"
                  fontWeight="bold"
                  fontSize="sm"
                  flex="1"
                  leftIcon={<ArrowLeftIcon className="h-4 w-4" />}
                >
                  Back
                </Button>
                <Button
                  colorScheme="blue"
                  onClick={handleProceedToPayment}
                  h="48px"
                  borderRadius="xl"
                  fontWeight="bold"
                  fontSize="sm"
                  flex="2"
                  bg="linear-gradient(135deg, #1e3a8a, #2563EB)"
                  _hover={{ bg: '#1d4ed8' }}
                  rightIcon={<ArrowRightIcon className="h-4 w-4" />}
                  isDisabled={selectedEventUids.length === 0}
                >
                  Continue ({selectedEventUids.length} Selected)
                </Button>
              </HStack>
            </VStack>
          )}

          {/* ═════════════════════════════════════════════════════════════════ */}
          {/* STEP 3: PAY & CONFIRM                                            */}
          {/* ═════════════════════════════════════════════════════════════════ */}
          {step === 3 && (
            <VStack spacing={5} align="stretch">
              <Box textAlign="center">
                <Text fontSize="md" fontWeight="bold" color="gray.800">
                  Payment & Screenshot Upload
                </Text>
                <Text fontSize="xs" color="gray.500" mt={0.5}>
                  Pay via UPI app or scan the QR code, then upload your payment screenshot
                </Text>
              </Box>

              {/* Registration Fee Summary */}
              <Box p={4} bg="blue.50" borderRadius="xl" border="1px solid" borderColor="blue.100">
                <Flex justify="space-between" align="center">
                  <Box>
                    <Text fontSize="xs" fontWeight="bold" color="blue.950" textTransform="uppercase">
                      Total Registration Fee
                    </Text>
                    <Text fontSize="xs" color="blue.800">
                      {selectedEventUids.length} event(s) × ₹{currentFeePerEvent}
                    </Text>
                  </Box>
                  <Text fontSize="2xl" fontWeight="black" color="#1e3a8a">
                    ₹{totalFee}
                  </Text>
                </Flex>
              </Box>

              {/* QR Code & Account Display */}
              <Box
                p={4}
                borderRadius="xl"
                border="2px solid"
                borderColor="#f2c14e"
                bg="white"
                textAlign="center"
              >
                {qrLoading ? (
                  <VStack py={8} spacing={3}>
                    <Spinner size="lg" color="#2563EB" />
                    <Text fontSize="xs" color="gray.500">Loading payment QR code...</Text>
                  </VStack>
                ) : activeQr ? (
                  <VStack spacing={3}>
                    {/* QR Image */}
                    <Box
                      w={{ base: "270px", sm: "310px" }}
                      h={{ base: "270px", sm: "310px" }}
                      mx="auto"
                      p={2}
                      borderRadius="2xl"
                      border="1px solid"
                      borderColor="gray.200"
                      bg="white"
                      boxShadow="sm"
                      display="flex"
                      alignItems="center"
                      justifyContent="center"
                    >
                      {activeQr.image_url ? (
                        <Image
                          src={activeQr.image_url}
                          alt="MasterClass UPI QR"
                          w="100%"
                          h="100%"
                          objectFit="contain"
                          borderRadius="xl"
                        />
                      ) : (
                        <VStack spacing={2}>
                          <QrCodeIcon className="h-16 w-16 text-gray-400" />
                          <Text fontSize="10px" color="gray.400">QR Image</Text>
                        </VStack>
                      )}
                    </Box>

                    {/* Account Information */}
                    <Box>
                      <Text fontSize="xs" fontWeight="bold" color="gray.800">
                        {activeQr.account_holder_name}
                      </Text>
                      <HStack justify="center" spacing={1} mt={0.5}>
                        <Text fontSize="xs" color="gray.500" fontFamily="mono">
                          {activeQr.upi_vpa}
                        </Text>
                        <Tooltip label="Copy UPI ID">
                          <Button
                            size="xs"
                            variant="ghost"
                            h="20px"
                            px={1}
                            onClick={() => {
                              navigator.clipboard.writeText(activeQr.upi_vpa);
                              toast({ title: 'UPI ID copied', status: 'info', duration: 1500 });
                            }}
                          >
                            <ClipboardDocumentIcon className="h-3.5 w-3.5 text-blue-600" />
                          </Button>
                        </Tooltip>
                      </HStack>
                    </Box>

                  </VStack>
                ) : (
                  <VStack py={4}>
                    <Text fontSize="xs" color="red.500">Failed to load QR code</Text>
                    <Button size="xs" onClick={fetchActiveQr}>Retry</Button>
                  </VStack>
                )}
              </Box>

              {/* Payment Screenshot Upload */}
              <FormControl isRequired>
                <FormLabel fontSize="xs" fontWeight="bold" color="gray.800" mb={2}>
                  Upload Payment Screenshot
                </FormLabel>
                <Box
                  as="label"
                  htmlFor="screenshot-upload"
                  display="block"
                  p={4}
                  borderRadius="xl"
                  border="2px dashed"
                  borderColor={
                    qualityCheckStatus === 'passed' ? 'green.400'
                    : qualityCheckStatus === 'failed' ? 'red.400'
                    : 'gray.300'
                  }
                  bg={
                    qualityCheckStatus === 'passed' ? 'green.50'
                    : qualityCheckStatus === 'failed' ? 'red.50'
                    : 'gray.50'
                  }
                  cursor="pointer"
                  transition="all 0.2s ease"
                  textAlign="center"
                >
                  <input
                    id="screenshot-upload"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    style={{ display: 'none' }}
                    onChange={handleScreenshotChange}
                  />
                  {qualityCheckStatus === 'checking' ? (
                    <VStack spacing={2} py={2}>
                      <Spinner size="md" color="#2563EB" />
                      <Text fontSize="xs" color="gray.500">Checking image quality...</Text>
                    </VStack>
                  ) : qualityCheckStatus === 'passed' ? (
                    <HStack justify="center" spacing={2}>
                      <CheckCircleIcon className="h-5 w-5 text-green-500" />
                      <Box textAlign="left">
                        <Text fontSize="xs" fontWeight="bold" color="green.700">Screenshot accepted</Text>
                        <Text fontSize="10px" color="green.600">{screenshotFile?.name}</Text>
                        <Text fontSize="10px" color="gray.500" mt={0.5}>Tap to replace</Text>
                      </Box>
                    </HStack>
                  ) : (
                    <VStack spacing={1} py={2}>
                      <DocumentCheckIcon className="h-8 w-8 text-gray-400" />
                      <Text fontSize="xs" fontWeight="bold" color="gray.700">Tap to upload screenshot</Text>
                      <Text fontSize="10px" color="gray.500">Use your camera or gallery • JPG / PNG</Text>
                    </VStack>
                  )}
                </Box>

                {qualityCheckStatus === 'failed' && qualityFailReasons.length > 0 && (
                  <Alert status="error" borderRadius="xl" mt={2} fontSize="xs" alignItems="flex-start">
                    <AlertIcon mt={0.5} />
                    <Box>
                      <AlertTitle fontSize="xs">Screenshot quality check failed</AlertTitle>
                      <AlertDescription>
                        <VStack align="stretch" spacing={0.5} mt={1}>
                          {qualityFailReasons.map((r, i) => (
                            <Text key={i}>• {r}</Text>
                          ))}
                        </VStack>
                        <Text mt={1.5} color="red.600">Please retake or choose a clearer photo and try again.</Text>
                      </AlertDescription>
                    </Box>
                  </Alert>
                )}

                <FormHelperText fontSize="11px" color="gray.500" mt={1.5}>
                  Take a screenshot of your UPI payment confirmation screen and upload it here.
                </FormHelperText>
              </FormControl>

              {/* Action Buttons */}
              <HStack spacing={3} pt={2}>
                <Button
                  variant="outline"
                  onClick={() => setStep(2)}
                  h="48px"
                  borderRadius="xl"
                  fontWeight="bold"
                  fontSize="sm"
                  flex="1"
                  isDisabled={submitting}
                  leftIcon={<ArrowLeftIcon className="h-4 w-4" />}
                >
                  Back
                </Button>
                <Button
                  colorScheme="blue"
                  onClick={handleFinalSubmit}
                  h="48px"
                  borderRadius="xl"
                  fontWeight="bold"
                  fontSize="sm"
                  flex="2"
                  bg="linear-gradient(135deg, #1e3a8a, #2563EB)"
                  _hover={{ bg: '#1d4ed8' }}
                  isLoading={submitting}
                  loadingText={submissionProgress || 'Submitting...'}
                  isDisabled={qualityCheckStatus !== 'passed' || !activeQr?.id}
                >
                  Confirm & Submit
                </Button>
              </HStack>
            </VStack>
          )}

          {/* ═════════════════════════════════════════════════════════════════ */}
          {/* STEP 4: SUCCESS / CONFIRMATION                                   */}
          {/* ═════════════════════════════════════════════════════════════════ */}
          {step === 4 && (
            <VStack spacing={6} align="stretch" py={2}>
              <Box textAlign="center">
                <Circle size="60px" bg="green.100" color="green.600" mx="auto" mb={3}>
                  <CheckIcon className="h-8 w-8 stroke-[3]" />
                </Circle>
                <Text fontSize="xl" fontWeight="black" color="gray.900">
                  Registration Confirmed!
                </Text>
                <Text fontSize="xs" color="gray.500" mt={1}>
                  Your MasterClass attendance boost registration is recorded.
                </Text>
              </Box>

              {/* Receipt Details Card */}
              <Box
                p={4}
                borderRadius="xl"
                border="1px solid"
                borderColor="green.200"
                bg="green.50"
              >
                <VStack spacing={3} align="stretch">
                  <Flex justify="space-between" align="center">
                    <Text fontSize="xs" color="gray.600">Student ID:</Text>
                    <Text fontSize="xs" fontWeight="bold" color="gray.900">{studentData?.stu_num}</Text>
                  </Flex>
                  <Flex justify="space-between" align="center">
                    <Text fontSize="xs" color="gray.600">Student Name:</Text>
                    <Text fontSize="xs" fontWeight="bold" color="gray.900">{studentData?.student_name}</Text>
                  </Flex>
                  <Flex justify="space-between" align="center">
                    <Text fontSize="xs" color="gray.600">Payment Screenshot:</Text>
                    <Badge colorScheme="green" fontSize="10px">Uploaded & Verified</Badge>
                  </Flex>
                  {activeQr?.account_holder_name && (
                    <Flex justify="space-between" align="center">
                      <Text fontSize="xs" color="gray.600">Paid To Account:</Text>
                      <Text fontSize="xs" fontWeight="bold" color="gray.900">{activeQr.account_holder_name}</Text>
                    </Flex>
                  )}
                  <Divider borderColor="green.200" />

                  <Text fontSize="xs" fontWeight="bold" color="green.900">
                    Registered Events ({completedRegistrations.length}):
                  </Text>
                  {completedRegistrations.map((reg, idx) => (
                    <Box key={reg.id || idx} p={2.5} bg="white" borderRadius="lg" border="1px solid" borderColor="green.100">
                      <HStack justify="space-between">
                        <Badge colorScheme="green" fontSize="10px">
                          {reg.event_uid}
                        </Badge>
                        <Badge bg="#f2c14e" color="blue.950" fontSize="10px" fontWeight="extrabold">
                          +10% Boost
                        </Badge>
                      </HStack>
                      <Text fontSize="xs" fontWeight="bold" color="gray.800" mt={1}>
                        Boost Target: {reg.boosted_sport_course}
                      </Text>
                    </Box>
                  ))}
                </VStack>
              </Box>

              {/* Informational Guidance */}
              <Box p={3.5} bg="blue.50" borderRadius="xl" border="1px solid" borderColor="blue.100">
                <HStack spacing={2.5} align="flex-start">
                  <DocumentCheckIcon className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
                  <Text fontSize="xs" color="blue.900" lineHeight="tall">
                    <strong>Next Steps:</strong> Attend the scheduled MasterClass event and punch your biometric attendance within the event start and end times. The +10% boost will automatically reflect on your sports dashboard!
                  </Text>
                </HStack>
              </Box>

              <Button
                colorScheme="blue"
                onClick={handleReset}
                h="48px"
                borderRadius="xl"
                fontWeight="bold"
                fontSize="sm"
                bg="linear-gradient(135deg, #1e3a8a, #2563EB)"
                _hover={{ bg: '#1d4ed8' }}
              >
                Register Another Student / Event
              </Button>
            </VStack>
          )}
        </Card>
      </Box>
    </Box>
  );
}
