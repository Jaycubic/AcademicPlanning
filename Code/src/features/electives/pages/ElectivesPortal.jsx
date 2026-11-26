import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Card,
  CardBody,
  Checkbox,
  Container,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Image,
  Input,
  Select,
  SimpleGrid,
  Spinner,
  Stack,
  Text,
  useToast,
  VStack,
} from '@chakra-ui/react'
import axios from 'axios'
import {
  saveSessionToken,
  getSessionToken,
  clearSessionToken,
} from '../utils/electivesSessionToken'

const API = '/api/electives-portal/v1'
const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)'

function messageFromError(error) {
  return error.response?.data?.error?.message || error.response?.data?.message || error.message || 'The request could not be completed. Please try again.'
}

/**
 * Build an axios request config that includes the localStorage Bearer token
 * as a fallback when cookies may not be available.
 */
function requestConfig(extra = {}) {
  const config = { withCredentials: true, ...extra }
  const token = getSessionToken()
  if (token) {
    config.headers = {
      ...(config.headers || {}),
      Authorization: `Bearer ${token}`,
    }
  }
  return config
}

export default function ElectivesPortal() {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [student, setStudent] = useState(null)
  const [studentId, setStudentId] = useState('')
  const [challengeId, setChallengeId] = useState('')
  const [code, setCode] = useState('')
  const [resendSeconds, setResendSeconds] = useState(0)
  const [deliveryStatus, setDeliveryStatus] = useState('')
  const [deliveryRefresh, setDeliveryRefresh] = useState(0)
  const [cycles, setCycles] = useState([])
  const [cycleId, setCycleId] = useState('')
  const [selectedTerm, setSelectedTerm] = useState('')
  const [options, setOptions] = useState([])
  const [credits, setCredits] = useState(null)
  const [selectionState, setSelectionState] = useState('NONE')
  const [selectedCodes, setSelectedCodes] = useState([])
  const [busy, setBusy] = useState(false)
  const idempotencyKeys = useRef(new Map())

  useEffect(() => {
    if (!challengeId) return undefined
    const timer = window.setInterval(() => {
      setResendSeconds((seconds) => {
        if (seconds <= 1) {
          window.clearInterval(timer)
          return 0
        }
        return seconds - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [challengeId, deliveryRefresh])

  useEffect(() => {
    if (!challengeId) return undefined
    let cancelled = false
    let timer
    let checks = 0

    const checkDelivery = async () => {
      if (cancelled) return
      checks += 1
      try {
        const response = await axios.post(
          `${API}/auth/code-status`,
          { challengeId },
          requestConfig()
        )
        const status = response.data?.data?.status || 'QUEUED'
        if (cancelled) return
        setDeliveryStatus(status)
        if (status === 'SENT' || status === 'FAILED') return
      } catch {
        if (!cancelled) setDeliveryStatus('UNAVAILABLE')
        return
      }

      if (checks >= 12) {
        setDeliveryStatus('CHECK_TIMEOUT')
        return
      }
      timer = window.setTimeout(checkDelivery, 5000)
    }

    timer = window.setTimeout(checkDelivery, 1500)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [challengeId, deliveryRefresh])

  const selectedSet = useMemo(() => new Set(selectedCodes), [selectedCodes])
  const currentCycle = cycles.find((cycle) => cycle.id === cycleId)
  const availableTerms = currentCycle?.terms || (currentCycle?.semester ? [currentCycle.semester] : [])

  const loadCycles = useCallback(async () => {
    try {
      let response;
      try {
        response = await axios.get(`${API}/student/cycles`, requestConfig())
      } catch (err) {
        response = await axios.get(`${API}/student/selection-windows`, requestConfig())
      }
      const rawList = response.data?.data?.cycles || response.data?.data?.windows || []
      const list = rawList.map((c) => {
        const id = String(c.id || c.planningCycleId || '');
        const planningCycleId = c.planningCycleId || Number(c.id);
        const terms = Array.isArray(c.terms) && c.terms.length > 0
          ? c.terms
          : (Array.isArray(c.targetTerms) ? c.targetTerms : (c.semester ? [c.semester] : []));
        const isOpen = c.isOpen !== undefined ? c.isOpen : (c.status === 'OPEN' || c.status === 'PUBLISHED');

        return {
          ...c,
          id,
          planningCycleId,
          title: c.title || `${c.academicYear || ''} Elective Selection`,
          academicYear: c.academicYear,
          status: c.status,
          isOpen,
          terms,
          selectedTerm: c.selectedTerm || terms[0] || c.semester || '',
        };
      });

      setCycles(list)
      const nextCycle = list.find((cycle) => cycle.isOpen) || list[0]
      const nextCycleId = nextCycle?.id || ''
      setCycleId(nextCycleId)
      const initialTerm = nextCycle?.selectedTerm || nextCycle?.terms?.[0] || nextCycle?.semester || ''
      setSelectedTerm(initialTerm)
      return { nextCycleId, initialTerm }
    } catch {
      setCycles([])
      return { nextCycleId: '', initialTerm: '' }
    }
  }, [])

  const loadCycleData = useCallback(async (id, term) => {
    if (!id) {
      setOptions([])
      setCredits(null)
      setSelectionState('NONE')
      setSelectedCodes([])
      return
    }

    const termParam = term ? `?term=${encodeURIComponent(term)}` : ''
    try {
      let optionResponse;
      let selectionResponse;
      try {
        [optionResponse, selectionResponse] = await Promise.all([
          axios.get(`${API}/student/cycles/${id}/options${termParam}`, requestConfig()),
          axios.get(`${API}/student/cycles/${id}/selection${termParam}`, requestConfig()),
        ]);
      } catch (err) {
        const fallbackTerm = term || 'default';
        [optionResponse, selectionResponse] = await Promise.all([
          axios.get(`${API}/student/planning-cycles/${id}/terms/${encodeURIComponent(fallbackTerm)}/options`, requestConfig()),
          axios.get(`${API}/student/planning-cycles/${id}/terms/${encodeURIComponent(fallbackTerm)}/selection`, requestConfig()),
        ]);
      }
      const optionData = optionResponse.data?.data || {}
      const allChoices = [...(optionData.options || []), ...(optionData.savedChoices || [])]
      setOptions(allChoices)
      setCredits(optionData.credits || null)
      const selectionData = selectionResponse.data?.data || {}
      setSelectionState(selectionData.state || 'NONE')
      setSelectedCodes(
        allChoices
          .filter((option) => option.alreadySelected || option.status === 'SELECTED' || option.status === 'FORCED')
          .map((option) => option.courseCode)
      )
    } catch (err) {
      console.warn('[ElectivesPortal] loadCycleData error:', err.message)
    }
  }, [])

  const loadStudent = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/auth/session`, requestConfig())
      setStudent(response.data?.data?.student || null)
      const { nextCycleId, initialTerm } = await loadCycles()
      if (nextCycleId) {
        await loadCycleData(nextCycleId, initialTerm)
      }
    } catch (error) {
      // 401 simply means student is not logged in yet — do not pop error banner
      if (error.response?.status !== 401 && error.response?.status !== 503) {
        toast({ status: 'error', title: messageFromError(error), isClosable: true })
      }
      setStudent(null)
      if (error.response?.status === 401) {
        clearSessionToken()
      }
    } finally {
      setLoading(false)
    }
  }, [loadCycleData, loadCycles, toast])

  useEffect(() => {
    loadStudent()
  }, [loadStudent])

  const requestCode = async (event, resend = false) => {
    event.preventDefault()
    if (!studentId.trim()) return
    setBusy(true)
    try {
      const response = await axios.post(
        `${API}/auth/request-code`,
        { studentId: studentId.trim(), resend },
        requestConfig()
      )
      setChallengeId(response.data?.data?.challengeId)
      setCode('')
      setDeliveryStatus('QUEUED')
      setDeliveryRefresh((refresh) => refresh + 1)
      setResendSeconds(Math.max(0, Number(response.data?.data?.resendAfterSeconds) || 60))
      toast({
        status: 'info',
        title: resend ? 'Resend request received' : 'Verification request received',
        description: 'We are checking email delivery. The code can take a short time to arrive.',
        duration: 6000,
        isClosable: true,
      })
    } catch (error) {
      toast({ status: 'error', title: messageFromError(error), isClosable: true })
    } finally {
      setBusy(false)
    }
  }

  const verifyCode = async (event) => {
    event.preventDefault()
    setBusy(true)
    try {
      const response = await axios.post(
        `${API}/auth/verify-code`,
        { studentId: studentId.trim(), challengeId, code: code.trim() },
        requestConfig()
      )
      const sessionToken = response.data?.data?.sessionToken
      if (sessionToken) {
        saveSessionToken(sessionToken)
      }
      setChallengeId('')
      setCode('')
      await loadStudent()
    } catch (error) {
      toast({ status: 'error', title: messageFromError(error), isClosable: true })
    } finally {
      setBusy(false)
    }
  }

  const signOut = async () => {
    setBusy(true)
    try {
      await axios.post(`${API}/auth/logout`, {}, requestConfig())
    } catch {
      // ignore
    } finally {
      clearSessionToken()
      setStudent(null)
      setCycles([])
      setOptions([])
      setCredits(null)
      setBusy(false)
    }
  }

  const saveSelection = async (submit = false) => {
    if (!cycleId) return
    setBusy(true)
    const keyName = `${cycleId}:${selectedTerm}:${submit ? 'submit' : 'draft'}`
    const idempotencyKey = idempotencyKeys.current.get(keyName) || crypto.randomUUID()
    idempotencyKeys.current.set(keyName, idempotencyKey)

    const endpoint = submit ? `${API}/student/cycles/${cycleId}/submit` : `${API}/student/cycles/${cycleId}/draft`
    const method = submit ? 'post' : 'put'

    try {
      let response;
      try {
        response = await axios[method](
          endpoint,
          {
            courseCodes: selectedCodes,
            term: selectedTerm,
          },
          requestConfig({
            headers: { 'Idempotency-Key': idempotencyKey },
          })
        );
      } catch (err) {
        const fallbackEndpoint = submit
          ? `${API}/student/planning-cycles/${cycleId}/terms/${encodeURIComponent(selectedTerm || 'default')}/submit`
          : `${API}/student/planning-cycles/${cycleId}/terms/${encodeURIComponent(selectedTerm || 'default')}/draft`;
        response = await axios[method](
          fallbackEndpoint,
          {
            courseCodes: selectedCodes,
            course_codes: selectedCodes,
          },
          requestConfig({
            headers: { 'Idempotency-Key': idempotencyKey },
          })
        );
      }
      setSelectionState(response.data?.data?.state || (submit ? 'SUBMITTED' : 'DRAFT'))
      idempotencyKeys.current.delete(keyName)
      toast({
        status: 'success',
        title: submit ? 'Elective choices submitted' : 'Draft saved',
        description: response.data?.data?.message || (submit ? 'Your choices were submitted successfully.' : 'Draft saved.'),
        isClosable: true,
      })
      await loadCycleData(cycleId, selectedTerm)
    } catch (error) {
      toast({ status: 'error', title: messageFromError(error), isClosable: true })
      try {
        await loadCycleData(cycleId, selectedTerm)
      } catch (refreshError) {
        console.warn('Could not refresh choices:', refreshError.message)
      }
    } finally {
      setBusy(false)
    }
  }

  const toggleCourse = (courseCode, checked) => {
    setSelectedCodes((current) => (
      checked
        ? [...new Set([...current, courseCode])]
        : current.filter((value) => value !== courseCode)
    ))
  }

  const renderCourse = (option) => {
    const isLocked = option.isForced || option.status === 'FORCED'
    const isSelected = selectedSet.has(option.courseCode)

    return (
      <Box
        key={`${option.courseCode}-${option.term || ''}`}
        bg="white"
        borderWidth="1.5px"
        borderColor={isSelected ? 'blue.400' : 'gray.200'}
        borderRadius="xl"
        p={4}
        shadow="xs"
        _hover={{ borderColor: 'blue.300', shadow: 'sm' }}
        transition="all 0.15s ease"
      >
        <Flex justify="space-between" align="start" wrap="wrap" gap={2}>
          <Checkbox
            isChecked={isSelected}
            isDisabled={!isOpen || busy || isLocked}
            onChange={(event) => toggleCourse(option.courseCode, event.target.checked)}
            size="lg"
            colorScheme="blue"
          >
            <VStack align="start" spacing={0} ml={1}>
              <HStack spacing={2}>
                <Text fontWeight="bold" fontSize="sm" color="gray.800">
                  {option.courseCode}
                </Text>
                {option.title && (
                  <Text fontWeight="medium" fontSize="sm" color="gray.700">
                    · {option.title}
                  </Text>
                )}
              </HStack>
              <Text fontSize="xs" color="gray.500" mt={0.5}>
                {option.credits} Credits · {option.department || option.area || 'General Elective'} {option.term ? `· Term: ${option.term}` : ''}
              </Text>
            </VStack>
          </Checkbox>

          <HStack spacing={2}>
            {isLocked && (
              <Badge bg="purple.50" color="purple.700" border="1px solid" borderColor="purple.200" px={2.5} py={0.5} borderRadius="full" fontSize="xs">
                Admin Locked (Forced)
              </Badge>
            )}
            {!isLocked && option.alreadySelected && (
              <Badge bg="green.50" color="green.700" border="1px solid" borderColor="green.200" px={2.5} py={0.5} borderRadius="full" fontSize="xs">
                Saved Choice
              </Badge>
            )}
            {!isLocked && !option.alreadySelected && (
              <Badge bg="blue.50" color="blue.700" border="1px solid" borderColor="blue.200" px={2.5} py={0.5} borderRadius="full" fontSize="xs">
                Eligible Option
              </Badge>
            )}
          </HStack>
        </Flex>
      </Box>
    )
  }

  if (loading) {
    return (
      <Flex minH="70vh" align="center" justify="center">
        <VStack spacing={4}>
          <Box
            bg="white"
            boxSize="56px"
            borderRadius="md"
            display="flex"
            alignItems="center"
            justifyContent="center"
            p={1.5}
            boxShadow="sm"
            border="1px solid"
            borderColor="gray.100"
          >
            <Image src="/Images/FLAME.png" alt="FLAME Logo" maxW="100%" maxH="100%" objectFit="contain" fallback={<Box />} />
          </Box>
          <Spinner size="lg" thickness="3px" color="blue.600" />
          <Text fontSize="sm" color="gray.600" fontWeight="medium">
            Loading FLAME Electives Portal...
          </Text>
        </VStack>
      </Flex>
    )
  }

  // ── Render: Sign In Screen ─────────────────────────────────────────────────
  if (!student) {
    return (
      <Box minH="100vh" bg="#f8fafc" py={{ base: 8, md: 14 }} px={4}>
        <Container maxW="md">
          {/* Header Branding */}
          <VStack spacing={3} mb={6} textAlign="center">
            <HStack justify="center" spacing={3}>
              <Box
                bg="white"
                boxSize="52px"
                borderRadius="md"
                display="flex"
                alignItems="center"
                justifyContent="center"
                p={1.5}
                boxShadow="sm"
                border="1px solid"
                borderColor="gray.100"
              >
                <Image src="/Images/FLAME.png" alt="FLAME Logo" maxW="100%" maxH="100%" objectFit="contain" fallback={<Box />} />
              </Box>
              <VStack align="start" spacing={0}>
                <Text fontSize="lg" fontWeight="black" color="blue.950" letterSpacing="tight">
                  FLAME UNIVERSITY
                </Text>
                <Text fontSize="xs" fontWeight="bold" color="blue.600" letterSpacing="wider">
                  PROGRAM OFFICE · ELECTIVES
                </Text>
              </VStack>
            </HStack>

            <Badge bg="#1e3a8a" color="#f2c14e" px={3} py={1} borderRadius="full" fontSize="xs" fontWeight="bold">
              COURSE ELECTIVES SELECTION PORTAL
            </Badge>
          </VStack>

          {/* Login Card */}
          <Card
            borderRadius="2xl"
            border="1px solid"
            borderColor="gray.200"
            boxShadow="0 10px 25px -5px rgba(0, 0, 0, 0.05)"
            bg="white"
            overflow="hidden"
          >
            <Box bg={gradientBg} p={6} color="white" textAlign="center">
              <Heading size="md" fontWeight="bold">Student Verification</Heading>
              <Text fontSize="xs" color="blue.100" mt={1}>
                Sign in with your registered Student ID and email verification code
              </Text>
            </Box>

            <CardBody p={{ base: 6, md: 8 }}>
              {!challengeId ? (
                <form onSubmit={requestCode}>
                  <Stack spacing={4}>
                    <FormControl isRequired>
                      <FormLabel fontSize="xs" fontWeight="bold" color="gray.700">Student ID / Cvue No.</FormLabel>
                      <Input
                        value={studentId}
                        onChange={(event) => setStudentId(event.target.value)}
                        placeholder="e.g. 100123"
                        autoComplete="username"
                        size="md"
                        focusBorderColor="blue.500"
                      />
                      <Text fontSize="xs" color="gray.500" mt={1}>
                        Enter numbers only. Located on your FLAME ID card.
                      </Text>
                    </FormControl>

                    <Button
                      type="submit"
                      bg={gradientBg}
                      color="white"
                      size="md"
                      _hover={{ opacity: 0.9 }}
                      isLoading={busy}
                      isDisabled={!studentId.trim()}
                    >
                      Send Verification Code
                    </Button>
                  </Stack>
                </form>
              ) : (
                <form onSubmit={verifyCode}>
                  <Stack spacing={4}>
                    <Alert
                      status={deliveryStatus === 'SENT' ? 'success' : deliveryStatus === 'FAILED' || deliveryStatus === 'UNAVAILABLE' ? 'warning' : 'info'}
                      borderRadius="md"
                      py={2}
                    >
                      <AlertIcon />
                      <Box>
                        <Text fontSize="xs">
                          Verification email status for ID <strong>{studentId}</strong>:
                          {' '}
                          {deliveryStatus === 'SENT' && 'accepted by the email server; check your inbox and spam folder.'}
                          {deliveryStatus === 'FAILED' && 'delivery failed after retries. Please resend or contact the program office if it continues.'}
                          {deliveryStatus === 'RETRYING' && 'the email server did not accept the message yet; delivery is being retried.'}
                          {deliveryStatus === 'UNAVAILABLE' && 'delivery status is temporarily unavailable. You can still resend when the timer ends.'}
                          {deliveryStatus === 'CHECK_TIMEOUT' && 'still waiting for an email delivery update. Check your inbox and spam folder, or resend when enabled.'}
                          {(!deliveryStatus || deliveryStatus === 'QUEUED') && 'the request is queued; checking delivery status.'}
                          {' '}Codes expire after five minutes.
                        </Text>
                      </Box>
                    </Alert>

                    <FormControl isRequired>
                      <FormLabel fontSize="xs" fontWeight="bold" color="gray.700">8-Digit Verification Code</FormLabel>
                      <Input
                        value={code}
                        onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="12345678"
                        size="lg"
                        textAlign="center"
                        letterSpacing="widest"
                        fontSize="xl"
                        fontWeight="bold"
                        focusBorderColor="blue.500"
                      />
                    </FormControl>

                    <Button
                      type="submit"
                      bg={gradientBg}
                      color="white"
                      size="md"
                      _hover={{ opacity: 0.9 }}
                      isLoading={busy}
                      isDisabled={code.length !== 8}
                    >
                      Verify and Continue
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      colorScheme="blue"
                      size="sm"
                      onClick={(event) => requestCode(event, true)}
                      isLoading={busy}
                      isDisabled={busy || resendSeconds > 0}
                    >
                      {resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : 'Resend verification code'}
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      color="gray.600"
                      onClick={() => {
                        setChallengeId('')
                        setCode('')
                        setDeliveryStatus('')
                        setResendSeconds(0)
                        setDeliveryRefresh((refresh) => refresh + 1)
                      }}
                    >
                      Use a different student ID
                    </Button>
                  </Stack>
                </form>
              )}
            </CardBody>
          </Card>
        </Container>
      </Box>
    )
  }

  // ── Render: Authenticated Student Portal ──────────────────────────────────
  const isOpen = currentCycle?.isOpen
  const savedChoices = options.filter((option) => option.alreadySelected || option.status === 'SELECTED' || option.status === 'FORCED')
  const availableOptions = options.filter((option) => !option.alreadySelected && option.status !== 'SELECTED' && option.status !== 'FORCED')

  // Normalized credits display
  const baseCredits = credits?.coreCredits ?? credits?.base ?? 0
  const selectedCredits = credits?.selectedCredits ?? credits?.selectedElectives ?? 0
  const projTotal = credits?.projectedTotal ?? (baseCredits + selectedCredits)
  const minTarget = credits?.minimumTargetCredits ?? credits?.minimumTarget ?? 18
  const maxTarget = credits?.maximumTargetCredits ?? credits?.maximumTarget ?? 21
  const shortfall = credits?.shortfall ?? Math.max(0, minTarget - projTotal)
  const overage = credits?.overage ?? Math.max(0, projTotal - maxTarget)
  const isWithinCreditRange = shortfall === 0 && overage === 0

  return (
    <Box minH="100vh" bg="#f8fafc" py={{ base: 5, md: 8 }} px={{ base: 3, md: 6 }}>
      <Container maxW="5xl">
        <Stack spacing={6}>
          {/* Header Branding Banner */}
          <Box
            borderRadius="2xl"
            p={{ base: 4, md: 5 }}
            bg={gradientBg}
            boxShadow="md"
            color="white"
          >
            <Flex justify="space-between" align="center" wrap="wrap" gap={3}>
              <HStack spacing={3}>
                <Box
                  bg="white"
                  boxSize="48px"
                  borderRadius="lg"
                  display="flex"
                  alignItems="center"
                  justifyContent="center"
                  p={1}
                  boxShadow="sm"
                >
                  <Image src="/Images/FLAME.png" alt="FLAME Logo" maxW="100%" maxH="100%" objectFit="contain" fallback={<Box />} />
                </Box>
                <Box>
                  <HStack spacing={2} mb={0.5}>
                    <Text fontSize="10px" fontWeight="bold" color="blue.200" letterSpacing="wider">
                      FLAME UNIVERSITY · PROGRAM OFFICE
                    </Text>
                    <Badge bg="#f2c14e" color="blue.950" px={2} py={0.2} borderRadius="full" fontSize="9px" fontWeight="extrabold">
                      ELECTIVES PORTAL
                    </Badge>
                  </HStack>
                  <Heading size="sm" color="white" fontWeight="bold">
                    {student.name || `Student ${student.studentId}`}
                  </Heading>
                  <Text fontSize="xs" color="blue.100">
                    ID: <strong>{student.studentId}</strong> · Batch: <strong>{student.batch || '—'}</strong> {student.degree ? `· ${student.degree}` : ''}
                  </Text>
                </Box>
              </HStack>

              <Button
                onClick={signOut}
                size="sm"
                variant="outline"
                color="white"
                borderColor="whiteAlpha.400"
                _hover={{ bg: 'whiteAlpha.200' }}
                isLoading={busy}
              >
                Sign out
              </Button>
            </Flex>
          </Box>

          {cycles.length === 0 ? (
            <Card borderRadius="xl" p={6} border="1px solid" borderColor="gray.200" bg="white">
              <Alert status="info" borderRadius="md">
                <AlertIcon />
                No published elective selection windows are currently open for your cohort. Please check back when announced by the Program Office.
              </Alert>
            </Card>
          ) : (
            <>
              {/* Planning Cycle & Term Selector */}
              <Card borderRadius="xl" p={4} border="1px solid" borderColor="gray.200" bg="white">
                <HStack spacing={4} flexWrap="wrap">
                  <FormControl maxW="md">
                    <FormLabel fontSize="xs" fontWeight="bold" color="gray.700">Selection Cycle</FormLabel>
                    <Select
                      size="sm"
                      value={cycleId}
                      onChange={async (event) => {
                        const newId = event.target.value
                        setCycleId(newId)
                        const found = cycles.find(c => c.id === newId)
                        const newTerm = found?.selectedTerm || found?.terms?.[0] || found?.semester || ''
                        setSelectedTerm(newTerm)
                        try {
                          await loadCycleData(newId, newTerm)
                        } catch (error) {
                          toast({ status: 'error', title: messageFromError(error), isClosable: true })
                        }
                      }}
                    >
                      {cycles.map((cycle) => (
                        <option key={cycle.id} value={cycle.id}>
                          {cycle.title || `${cycle.academicYear} Elective Selection`}
                        </option>
                      ))}
                    </Select>
                  </FormControl>

                  {availableTerms.length > 1 && (
                    <FormControl maxW="xs">
                      <FormLabel fontSize="xs" fontWeight="bold" color="gray.700">Target Term / Semester</FormLabel>
                      <Select
                        size="sm"
                        value={selectedTerm}
                        onChange={async (event) => {
                          const newTerm = event.target.value
                          setSelectedTerm(newTerm)
                          try {
                            await loadCycleData(cycleId, newTerm)
                          } catch (error) {
                            toast({ status: 'error', title: messageFromError(error), isClosable: true })
                          }
                        }}
                      >
                        {availableTerms.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </Select>
                    </FormControl>
                  )}
                </HStack>
              </Card>

              {!isOpen && (
                <Alert status="warning" borderRadius="md">
                  <AlertIcon />
                  This selection window is not currently open for modifications. You can view your current choices below.
                </Alert>
              )}

              {/* Per-Term Credit Summary Cards */}
              <SimpleGrid columns={{ base: 2, md: 4 }} spacing={3}>
                <Box bg="white" borderWidth="1px" borderColor="gray.200" borderRadius="xl" p={3.5} shadow="xs">
                  <Text fontSize="xs" color="gray.500" fontWeight="bold">CORE CREDITS ({selectedTerm || 'Term'})</Text>
                  <Text fontSize="xl" fontWeight="bold" color="gray.800">{Number(baseCredits).toFixed(2)}</Text>
                </Box>
                <Box bg="white" borderWidth="1px" borderColor="gray.200" borderRadius="xl" p={3.5} shadow="xs">
                  <Text fontSize="xs" color="gray.500" fontWeight="bold">ELECTIVE CREDITS</Text>
                  <Text fontSize="xl" fontWeight="bold" color="blue.600">{Number(selectedCredits).toFixed(2)}</Text>
                </Box>
                <Box bg="white" borderWidth="1px" borderColor="gray.200" borderRadius="xl" p={3.5} shadow="xs">
                  <Text fontSize="xs" color="gray.500" fontWeight="bold">PROJECTED TOTAL</Text>
                  <Text fontSize="xl" fontWeight="bold" color={isWithinCreditRange ? 'green.600' : 'orange.600'}>
                    {Number(projTotal).toFixed(2)}
                  </Text>
                </Box>
                <Box bg="white" borderWidth="1px" borderColor="gray.200" borderRadius="xl" p={3.5} shadow="xs">
                  <Text fontSize="xs" color="gray.500" fontWeight="bold">CREDIT RANGE</Text>
                  <HStack align="baseline" spacing={1}>
                    <Text fontSize="xl" fontWeight="bold" color={isWithinCreditRange ? 'green.600' : 'orange.600'}>
                      {isWithinCreditRange ? 'Met' : shortfall > 0 ? `-${Number(shortfall).toFixed(2)}` : `+${Number(overage).toFixed(2)}`}
                    </Text>
                    <Text fontSize="xs" color="gray.500">{minTarget}–{maxTarget} cr</Text>
                  </HStack>
                </Box>
              </SimpleGrid>

              {!isWithinCreditRange && (
                <Alert status="warning" borderRadius="md" py={2}>
                  <AlertIcon />
                  <Text fontSize="xs">
                    {shortfall > 0
                      ? <>You need <strong>{Number(shortfall).toFixed(2)} more credits</strong> to reach this semester’s {minTarget}–{maxTarget} credit range.</>
                      : <>You are <strong>{Number(overage).toFixed(2)} credits above</strong> this semester’s {minTarget}–{maxTarget} credit range.</>}
                  </Text>
                </Alert>
              )}

              {/* Course Selection Lists */}
              <Stack spacing={4}>
                {savedChoices.length > 0 && (
                  <Box>
                    <Text fontWeight="bold" fontSize="sm" color="gray.700" mb={2}>
                      Selected Choices ({selectedTerm || 'This Term'})
                    </Text>
                    <Stack spacing={2.5}>
                      {savedChoices.map(renderCourse)}
                    </Stack>
                  </Box>
                )}

                {availableOptions.length > 0 && (
                  <Box>
                    <Text fontWeight="bold" fontSize="sm" color="gray.700" mb={2}>
                      Available Elective Options
                    </Text>
                    <Stack spacing={2.5}>
                      {availableOptions.map(renderCourse)}
                    </Stack>
                  </Box>
                )}

                {options.length === 0 && (
                  <Alert status="info" borderRadius="md">
                    <AlertIcon />
                    No eligible elective options found for {selectedTerm || 'this term'}.
                  </Alert>
                )}
              </Stack>

              {/* Action Buttons */}
              <Flex justify="space-between" align="center" wrap="wrap" gap={3} pt={2} pb={6}>
                <Text fontSize="xs" color="gray.500">
                  Submission Status: <Badge colorScheme={selectionState === 'SUBMITTED' ? 'green' : 'orange'}>{selectionState}</Badge>
                </Text>
                <HStack spacing={3}>
                  <Button
                    variant="outline"
                    colorScheme="blue"
                    size="sm"
                    onClick={() => saveSelection(false)}
                    isLoading={busy}
                    isDisabled={!isOpen}
                  >
                    Save Draft
                  </Button>
                  <Button
                    bg={gradientBg}
                    color="white"
                    size="sm"
                    _hover={{ opacity: 0.9 }}
                    onClick={() => saveSelection(true)}
                    isLoading={busy}
                    isDisabled={!isOpen}
                  >
                    Submit Choices
                  </Button>
                </HStack>
              </Flex>
            </>
          )}
        </Stack>
      </Container>
    </Box>
  )
}
