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
  Tabs,
  TabList,
  Tab,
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
  return error.response?.data?.error?.message || error.message || 'The request could not be completed. Please try again.'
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
  const [selectedTerm, setSelectedTerm] = useState('')
  const [options, setOptions] = useState([])
  const [credits, setCredits] = useState(null)
  const [selectionState, setSelectionState] = useState('NONE')
  const [selectedCodes, setSelectedCodes] = useState([])
  const [busy, setBusy] = useState(false)
  const idempotencyKeys = useRef(new Map())

  const selectedSet = useMemo(() => new Set(selectedCodes), [selectedCodes])
  const currentCycle = cycles.find((cycle) => cycle.id === cycleId)
  const availableTerms = currentCycle?.terms || (currentCycle?.semester ? [currentCycle.semester] : [])

  const loadCycles = useCallback(async () => {
    const response = await axios.get(`${API}/student/cycles`, requestConfig())
    const list = response.data?.data?.cycles || []
    setCycles(list)
    const nextCycle = list.find((cycle) => cycle.isOpen) || list[0]
    const nextCycleId = nextCycle?.id || ''
    setCycleId(nextCycleId)
    const initialTerm = nextCycle?.selectedTerm || nextCycle?.terms?.[0] || nextCycle?.semester || ''
    setSelectedTerm(initialTerm)
    return { nextCycleId, initialTerm }
  }, [])

  const loadCycleData = useCallback(async (id, term = '') => {
    if (!id) {
      setOptions([])
      setCredits(null)
      setSelectionState('NONE')
      setSelectedCodes([])
      return
    }
    const termQuery = term ? `?term=${encodeURIComponent(term)}` : ''
    const [optionResponse, selectionResponse] = await Promise.all([
      axios.get(`${API}/student/cycles/${id}/options${termQuery}`, requestConfig()),
      axios.get(`${API}/student/cycles/${id}/selection${termQuery}`, requestConfig()),
    ])
    const optionData = optionResponse.data?.data || {}
    const allChoices = [...(optionData.options || []), ...(optionData.savedChoices || [])]
    setOptions(allChoices)
    setCredits(optionData.credits || null)
    if (optionData.term && !term) {
      setSelectedTerm(optionData.term)
    }

    const selectionData = selectionResponse.data?.data || {}
    setSelectionState(selectionData.state || 'NONE')
    const activeSelected = allChoices
      .filter((option) => option.alreadySelected || option.status === 'SELECTED' || option.status === 'FORCED')
      .map((option) => option.courseCode)
    setSelectedCodes(activeSelected)
  }, [])

  const loadStudent = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/auth/session`, requestConfig())
      setStudent(response.data?.data?.student)
      const { nextCycleId, initialTerm } = await loadCycles()
      await loadCycleData(nextCycleId, initialTerm)
    } catch (error) {
      if (error.response?.status !== 401) {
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

  const requestCode = async (event) => {
    event.preventDefault()
    setBusy(true)
    try {
      const response = await axios.post(
        `${API}/auth/request-code`,
        { studentId },
        requestConfig()
      )
      setChallengeId(response.data?.data?.challengeId)
      toast({ status: 'info', title: response.data?.data?.message, duration: 6000, isClosable: true })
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
      const response = await axios[method](
        endpoint,
        {
          courseCodes: selectedCodes,
          term: selectedTerm,
        },
        requestConfig({
          headers: { 'Idempotency-Key': idempotencyKey },
        })
      )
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
        toast({ status: 'warning', title: `Could not refresh choices: ${messageFromError(refreshError)}`, isClosable: true })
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
    return (
      <Box key={`${option.courseCode}-${option.term || ''}`} bg="white" borderWidth="1px" borderRadius="lg" p={4} shadow="xs">
        <HStack justify="space-between" align="start">
          <Checkbox
            isChecked={selectedSet.has(option.courseCode)}
            isDisabled={!isOpen || busy || isLocked}
            onChange={(event) => toggleCourse(option.courseCode, event.target.checked)}
          >
            <Text fontWeight="semibold">{option.courseCode}{option.title ? ` · ${option.title}` : ''}</Text>
          </Checkbox>
          <HStack spacing={2}>
            {isLocked && <Badge colorScheme="purple">Admin Locked (Forced)</Badge>}
            {!isLocked && option.alreadySelected && <Badge colorScheme="green">Saved Choice</Badge>}
            {!isLocked && !option.alreadySelected && <Badge colorScheme="blue">Eligible Option</Badge>}
          </HStack>
        </HStack>
        <Text ml={6} mt={1} fontSize="sm" color="gray.600">
          {option.credits} credits · Term: {option.term || selectedTerm} {option.department ? `· ${option.department}` : ''}
        </Text>
      </Box>
    )
  }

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
  const savedChoices = options.filter((option) => option.alreadySelected || option.status === 'SELECTED' || option.status === 'FORCED')
  const availableOptions = options.filter((option) => !option.alreadySelected && option.status !== 'SELECTED' && option.status !== 'FORCED')

  // Normalized credits display
  const baseCredits = credits?.coreCredits ?? credits?.base ?? 0
  const selectedCredits = credits?.selectedCredits ?? credits?.selectedElectives ?? 0
  const projTotal = credits?.projectedTotal ?? (baseCredits + selectedCredits)
  const minTarget = credits?.minimumTargetCredits ?? credits?.minimumTarget ?? 18
  const shortfall = credits?.shortfall ?? Math.max(0, minTarget - projTotal)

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
            <HStack spacing={4} flexWrap="wrap">
              <FormControl maxW="md">
                <FormLabel fontWeight="bold">Planning cycle</FormLabel>
                <Select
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
                  <FormLabel fontWeight="bold">Target Term / Semester</FormLabel>
                  <Select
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

            {!isOpen && <Alert status="warning"><AlertIcon />This selection window is not currently open for modifications.</Alert>}

            {/* Per-Term Credit Summary Cards */}
            <SimpleGrid columns={{ base: 1, md: 4 }} spacing={4}>
              <Box bg="white" borderWidth="1px" borderRadius="lg" p={4} shadow="xs">
                <Text fontSize="sm" color="gray.600">Core Allocated Credits ({selectedTerm || 'Term'})</Text>
                <Text fontSize="2xl" fontWeight="bold" color="gray.800">{Number(baseCredits).toFixed(2)}</Text>
              </Box>
              <Box bg="white" borderWidth="1px" borderRadius="lg" p={4} shadow="xs">
                <Text fontSize="sm" color="gray.600">Selected Electives</Text>
                <Text fontSize="2xl" fontWeight="bold" color="blue.600">{Number(selectedCredits).toFixed(2)}</Text>
              </Box>
              <Box bg="white" borderWidth="1px" borderRadius="lg" p={4} shadow="xs">
                <Text fontSize="sm" color="gray.600">Projected Term Total</Text>
                <Text fontSize="2xl" fontWeight="bold" color={projTotal >= minTarget ? 'green.600' : 'orange.600'}>
                  {Number(projTotal).toFixed(2)}
                </Text>
              </Box>
              <Box bg="white" borderWidth="1px" borderRadius="lg" p={4} shadow="xs">
                <Text fontSize="sm" color="gray.600">Term Credit Target / Shortfall</Text>
                <HStack align="baseline">
                  <Text fontSize="2xl" fontWeight="bold" color={shortfall > 0 ? 'red.600' : 'green.600'}>
                    {shortfall > 0 ? `-${Number(shortfall).toFixed(2)}` : 'Met'}
                  </Text>
                  <Text fontSize="xs" color="gray.500">of {minTarget} cr</Text>
                </HStack>
              </Box>
            </SimpleGrid>

            {shortfall > 0 && (
              <Alert status="warning" borderRadius="md">
                <AlertIcon />
                You are currently {Number(shortfall).toFixed(2)} credits short of the minimum {minTarget}-credit term requirement. Please select additional electives.
              </Alert>
            )}

            <HStack justify="space-between" align="center">
              <Text color="gray.600">
                Minimum target: <strong>{Number(minTarget).toFixed(2)} credits</strong> · Submission Status: <Badge colorScheme={selectionState === 'SUBMITTED' ? 'green' : 'orange'}>{selectionState}</Badge>
              </Text>
            </HStack>

            <Stack spacing={4}>
              {savedChoices.length > 0 && (
                <>
                  <Text fontWeight="bold" fontSize="md">Current Choices ({selectedTerm || 'This Term'})</Text>
                  {savedChoices.map(renderCourse)}
                </>
              )}
              {availableOptions.length > 0 && (
                <>
                  <Text fontWeight="bold" fontSize="md" pt={2}>Available Elective Options</Text>
                  {availableOptions.map(renderCourse)}
                </>
              )}
              {options.length === 0 && <Alert status="info"><AlertIcon />No eligible elective options found for {selectedTerm || 'this term'}.</Alert>}
            </Stack>

            <HStack justify="end" flexWrap="wrap" pt={4}>
              <Button variant="outline" colorScheme="blue" onClick={() => saveSelection(false)} isLoading={busy} isDisabled={!isOpen}>Save draft</Button>
              <Button bg={gradientBg} color="white" _hover={{ opacity: 0.9 }} onClick={() => saveSelection(true)} isLoading={busy} isDisabled={!isOpen}>Submit choices</Button>
            </HStack>
          </>
        )}
      </Stack>
    </Container>
  )
}
