import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Container,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  SimpleGrid,
  Select,
  Spinner,
  Stack,
  Text,
  useToast,
} from '@chakra-ui/react'
import axios from 'axios'
import {
  saveSessionToken,
  getSessionToken,
  clearSessionToken,
} from '../utils/electivesSessionToken'

const API = '/api/electives-portal/v1'
const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)'

function messageFromError(error) {
  return error.response?.data?.error?.message || 'The request could not be completed. Please try again.'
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
  const [cycles, setCycles] = useState([])
  const [cycleId, setCycleId] = useState('')
  const [options, setOptions] = useState([])
  const [credits, setCredits] = useState(null)
  const [selectionState, setSelectionState] = useState('NONE')
  const [selectedCodes, setSelectedCodes] = useState([])
  const [busy, setBusy] = useState(false)
  const idempotencyKeys = useRef(new Map())

  const selectedSet = useMemo(() => new Set(selectedCodes), [selectedCodes])
  const currentCycle = cycles.find((cycle) => cycle.id === cycleId)

  const loadCycles = useCallback(async () => {
    const response = await axios.get(`${API}/student/cycles`, requestConfig())
    const list = response.data.data.cycles || []
    setCycles(list)
    const nextCycleId = list.find((cycle) => cycle.isOpen)?.id || list[0]?.id || ''
    setCycleId(nextCycleId)
    return nextCycleId
  }, [])

  const loadCycleData = useCallback(async (id) => {
    if (!id) {
      setOptions([])
      setCredits(null)
      setSelectionState('NONE')
      setSelectedCodes([])
      return
    }
    const [optionResponse, selectionResponse] = await Promise.all([
      axios.get(`${API}/student/cycles/${id}/options`, requestConfig()),
      axios.get(`${API}/student/cycles/${id}/selection`, requestConfig()),
    ])
    const optionData = optionResponse.data.data
    const allChoices = [...(optionData.options || []), ...(optionData.savedChoices || [])]
    setOptions(allChoices)
    setCredits(optionData.credits)
    const selectionData = selectionResponse.data.data
    setSelectionState(selectionData.state || 'NONE')
    setSelectedCodes(
      allChoices
        .filter((option) => option.alreadySelected)
        .map((option) => option.courseCode)
    )
  }, [])

  const loadStudent = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/auth/session`, requestConfig())
      setStudent(response.data.data.student)
      const nextCycleId = await loadCycles()
      await loadCycleData(nextCycleId)
    } catch (error) {
      if (error.response?.status !== 401) {
        toast({ status: 'error', title: messageFromError(error), isClosable: true })
      }
      setStudent(null)
      // If session is invalid, clear the stored token too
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

  const requestCode = async (event) => {
    event.preventDefault()
    setBusy(true)
    try {
      const response = await axios.post(
        `${API}/auth/request-code`,
        { studentId },
        requestConfig()
      )
      setChallengeId(response.data.data.challengeId)
      toast({ status: 'info', title: response.data.data.message, duration: 6000, isClosable: true })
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
        { studentId, challengeId, code },
        requestConfig()
      )
      // Store the session token in localStorage as a cookie fallback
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
    } catch (error) {
      toast({ status: 'error', title: messageFromError(error), isClosable: true })
    } finally {
      clearSessionToken()
      setStudent(null)
      setCycles([])
      setOptions([])
      setBusy(false)
    }
  }

  const saveSelection = async (submit) => {
    if (!currentCycle) return
    setBusy(true)
    const selectionKey = [...selectedCodes].map((value) => value.trim().toUpperCase()).sort().join(',')
    const keyName = `${cycleId}:${submit ? 'submit' : 'draft'}:${selectionKey}`
    const idempotencyKey = idempotencyKeys.current.get(keyName) || window.crypto.randomUUID()
    idempotencyKeys.current.set(keyName, idempotencyKey)
    try {
      const endpoint = submit ? 'submit' : 'draft'
      const response = await axios.request(
        requestConfig({
          method: submit ? 'POST' : 'PUT',
          url: `${API}/student/cycles/${cycleId}/${endpoint}`,
          data: { course_codes: selectedCodes },
          headers: { 'Idempotency-Key': idempotencyKey },
        })
      )
      setSelectionState(response.data.data.state)
      idempotencyKeys.current.delete(keyName)
      toast({
        status: 'success',
        title: submit ? 'Elective choices submitted' : 'Draft saved',
        description: `Revision ${response.data.data.revision} has been recorded.`,
        isClosable: true,
      })
      await loadCycleData(cycleId)
    } catch (error) {
      toast({ status: 'error', title: messageFromError(error), isClosable: true })
      try {
        await loadCycleData(cycleId)
      } catch (refreshError) {
        toast({ status: 'warning', title: `Could not refresh current choices: ${messageFromError(refreshError)}`, isClosable: true })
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

  const renderCourse = (option) => (
    <Box key={`${option.courseCode}-${option.department || ''}`} bg="white" borderWidth="1px" borderRadius="lg" p={4}>
      <HStack justify="space-between" align="start">
        <Checkbox
          isChecked={selectedSet.has(option.courseCode)}
          isDisabled={!isOpen || busy}
          onChange={(event) => toggleCourse(option.courseCode, event.target.checked)}
        >
          <Text fontWeight="semibold">{option.courseCode}{option.courseTitle ? ` · ${option.courseTitle}` : ''}</Text>
        </Checkbox>
        <Badge colorScheme="blue">
          {option.alreadySelected ? 'Saved choice' : option.sourceType}
        </Badge>
      </HStack>
      <Text ml={6} mt={1} fontSize="sm" color="gray.600">
        {option.credits} credits{option.department ? ` · ${option.department}` : ''}
      </Text>
    </Box>
  )

  if (loading) {
    return <Box minH="60vh" display="grid" placeItems="center"><Spinner size="xl" /></Box>
  }

  if (!student) {
    return (
      <Container maxW="md" py={{ base: 8, md: 16 }}>
        <Box bg="white" borderRadius="xl" boxShadow="lg" p={{ base: 6, md: 8 }}>
          <Heading size="lg" mb={2} color="blue.800">Course Electives</Heading>
          <Text color="gray.600" mb={6}>Sign in with your registered student ID and email verification code.</Text>
          {!challengeId ? (
            <form onSubmit={requestCode}>
              <Stack spacing={4}>
                <FormControl isRequired>
                  <FormLabel>Student ID</FormLabel>
                  <Input value={studentId} onChange={(event) => setStudentId(event.target.value)} autoComplete="username" />
                </FormControl>
                <Button type="submit" bg={gradientBg} color="white" _hover={{ opacity: 0.9 }} isLoading={busy}>Send verification code</Button>
              </Stack>
            </form>
          ) : (
            <form onSubmit={verifyCode}>
              <Stack spacing={4}>
                <Alert status="info"><AlertIcon />If the details match an eligible student record, a code has been sent to the registered email.</Alert>
                <FormControl isRequired>
                  <FormLabel>8-digit verification code</FormLabel>
                  <Input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" />
                </FormControl>
                <Button type="submit" bg={gradientBg} color="white" _hover={{ opacity: 0.9 }} isLoading={busy} isDisabled={code.length !== 8}>Verify and continue</Button>
                <Button variant="ghost" onClick={() => setChallengeId('')}>Use a different student ID</Button>
              </Stack>
            </form>
          )}
        </Box>
      </Container>
    )
  }

  const isOpen = currentCycle?.isOpen
  const savedChoices = options.filter((option) => option.alreadySelected)
  const availableOptions = options.filter((option) => !option.alreadySelected)
  return (
    <Container maxW="6xl" py={{ base: 5, md: 10 }}>
      <Stack spacing={6}>
        <HStack justify="space-between" align="start" flexWrap="wrap">
          <Box flex="1" borderRadius="lg" px={5} py={4} bg={gradientBg}>
            <Heading size="lg" color="white">Course Electives</Heading>
            <Text color="blue.100" mt={1}>{student.name || student.studentId} · {student.batch || ''}</Text>
          </Box>
          <Button onClick={signOut} variant="outline" colorScheme="blue" isLoading={busy}>Sign out</Button>
        </HStack>

        {cycles.length === 0 ? (
          <Alert status="info"><AlertIcon />No published elective cycles are currently available for your academic profile.</Alert>
        ) : (
          <>
            <FormControl maxW="lg">
              <FormLabel>Planning cycle</FormLabel>
              <Select
                value={cycleId}
                onChange={async (event) => {
                  setCycleId(event.target.value)
                  try { await loadCycleData(event.target.value) } catch (error) {
                    toast({ status: 'error', title: messageFromError(error), isClosable: true })
                  }
                }}
              >
                {cycles.map((cycle) => (
                  <option key={cycle.id} value={cycle.id}>
                    {cycle.title} · {cycle.academicYear} · {cycle.semester}
                  </option>
                ))}
              </Select>
            </FormControl>
            {!isOpen && <Alert status="warning"><AlertIcon />This cycle is not currently accepting changes.</Alert>}
            <SimpleGrid columns={{ base: 1, md: 4 }} spacing={4}>
              {[
                ['Existing allocated credits', credits?.base],
                ['Eligible elective credits', credits?.eligibleElectives],
                ['Selected elective credits', credits?.selectedElectives],
                ['Projected term total', credits?.projectedTotal],
              ].map(([label, amount]) => (
                <Box key={label} bg="white" borderWidth="1px" borderRadius="lg" p={4}>
                  <Text fontSize="sm" color="gray.600">{label}</Text>
                  <Text fontSize="2xl" fontWeight="bold">{Number(amount || 0).toFixed(2)}</Text>
                </Box>
              ))}
            </SimpleGrid>
            <Text color="gray.600">
              Minimum configured total: {Number(credits?.minimumTarget || 0).toFixed(2)} credits · Current state: <Badge>{selectionState}</Badge>
            </Text>
            <Stack spacing={3}>
              {savedChoices.length > 0 && (
                <>
                  <Text fontWeight="semibold">Existing saved choices</Text>
                  {savedChoices.map(renderCourse)}
                </>
              )}
              {availableOptions.length > 0 && (
                <>
                  <Text fontWeight="semibold" pt={2}>Eligible electives</Text>
                  {availableOptions.map(renderCourse)}
                </>
              )}
              {options.length === 0 && <Alert status="info"><AlertIcon />No eligible elective options are available for this cycle.</Alert>}
            </Stack>
            <HStack justify="end" flexWrap="wrap">
              <Button variant="outline" colorScheme="blue" onClick={() => saveSelection(false)} isLoading={busy} isDisabled={!isOpen}>Save draft</Button>
              <Button bg={gradientBg} color="white" _hover={{ opacity: 0.9 }} onClick={() => saveSelection(true)} isLoading={busy} isDisabled={!isOpen}>Submit choices</Button>
            </HStack>
          </>
        )}
      </Stack>
    </Container>
  )
}
