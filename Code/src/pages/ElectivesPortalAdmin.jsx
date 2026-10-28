import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Container,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  Select,
  SimpleGrid,
  Spinner,
  Stack,
  Table,
  Tbody,
  Td,
  Text,
  Textarea,
  Th,
  Thead,
  Tr,
  useToast,
} from '@chakra-ui/react'
import axios from 'axios'

const API = '/api/electives-portal/v1/admin'
const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)'

function localDateTime(value) {
  const date = new Date(value)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

function errorMessage(error) {
  return error.response?.data?.error?.message || 'The request could not be completed.'
}

export default function ElectivesPortalAdmin() {
  const toast = useToast()
  const [cycles, setCycles] = useState([])
  const [issues, setIssues] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    planningCycleId: '',
    academicYear: '',
    semester: '',
    batch: '',
    programLevel: 'UG',
    department: '',
    displayTitle: '',
    opensAt: localDateTime(Date.now() + 60 * 60 * 1000),
    closesAt: localDateTime(Date.now() + 24 * 60 * 60 * 1000),
    minimumTargetCredits: '18',
    maximumElectiveCount: '',
    groupRules: '{}',
  })

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [cycleResponse, issueResponse] = await Promise.all([
        axios.get(`${API}/cycles`, { withCredentials: true }),
        axios.get(`${API}/resolutions`, { withCredentials: true }),
      ])
      setCycles(cycleResponse.data.data.cycles || [])
      setIssues(issueResponse.data.data.issues || [])
    } catch (error) {
      toast({ status: 'error', title: errorMessage(error), isClosable: true })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => { refresh() }, [refresh])

  const setField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
  }

  const createCycle = async (event) => {
    event.preventDefault()
    setSaving(true)
    try {
      const groupRules = JSON.parse(form.groupRules)
      await axios.post(`${API}/cycles`, {
        planningCycleId: Number(form.planningCycleId),
        academicYear: form.academicYear,
        semester: form.semester,
        batch: form.batch,
        programLevel: form.programLevel,
        department: form.department || null,
        displayTitle: form.displayTitle,
        opensAt: new Date(form.opensAt).toISOString(),
        closesAt: new Date(form.closesAt).toISOString(),
        minimumTargetCredits: Number(form.minimumTargetCredits),
        maximumElectiveCount: Number(form.maximumElectiveCount),
        creditBasisStatuses: ['ALLOCATED', 'FORCED'],
        groupRules,
      }, { withCredentials: true })
      toast({ status: 'success', title: 'Draft cycle created', isClosable: true })
      await refresh()
    } catch (error) {
      toast({ status: 'error', title: errorMessage(error), isClosable: true })
    } finally {
      setSaving(false)
    }
  }

  const cycleAction = async (cycle, action) => {
    setSaving(true)
    try {
      await axios.post(`${API}/cycles/${cycle.id}/${action}`, {}, { withCredentials: true })
      toast({ status: 'success', title: `Cycle ${action} completed`, isClosable: true })
      await refresh()
    } catch (error) {
      toast({ status: 'error', title: errorMessage(error), isClosable: true })
    } finally {
      setSaving(false)
    }
  }

  const resolveIssue = async (issue) => {
    const note = window.prompt(`Confirm that ${issue.courseCode} now has an explicit ACTIVE or DROPPED decision in Course Review. Enter a resolution note:`)
    if (!note?.trim()) return
    setSaving(true)
    try {
      await axios.post(`${API}/resolutions/${issue.id}/resolve`, { note }, { withCredentials: true })
      toast({ status: 'success', title: 'Course decision issue resolved', isClosable: true })
      await refresh()
    } catch (error) {
      toast({ status: 'error', title: errorMessage(error), isClosable: true })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Container maxW="7xl" py={{ base: 5, md: 8 }}>
      <Stack spacing={8}>
        <HStack justify="space-between" flexWrap="wrap">
          <Box flex="1" borderRadius="lg" px={5} py={4} bg={gradientBg}>
            <Heading size="lg" color="white">Course Electives</Heading>
            <Text color="blue.100" mt={1}>Create and publish elective cycles; course decisions remain managed in Course Review.</Text>
          </Box>
          <Button onClick={refresh} variant="outline" colorScheme="blue" isLoading={loading}>Refresh</Button>
        </HStack>

        <Box as="form" onSubmit={createCycle} bg="white" borderWidth="1px" borderRadius="xl" p={{ base: 4, md: 6 }}>
          <Heading size="md" mb={5}>Create a draft cycle</Heading>
          <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4}>
            <FormControl isRequired>
              <FormLabel>Planning cycle ID</FormLabel>
              <Input type="number" min="1" value={form.planningCycleId} onChange={setField('planningCycleId')} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>Academic year (YYYY-YY)</FormLabel>
              <Input placeholder="2025-26" value={form.academicYear} onChange={setField('academicYear')} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>Term / semester</FormLabel>
              <Input value={form.semester} onChange={setField('semester')} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>Batch</FormLabel>
              <Input value={form.batch} onChange={setField('batch')} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>Program level</FormLabel>
              <Select value={form.programLevel} onChange={setField('programLevel')}>
                <option value="UG">UG</option>
                <option value="BDES">BDes</option>
                <option value="PG">PG</option>
                <option value="MSC">MSc</option>
              </Select>
            </FormControl>
            <FormControl>
              <FormLabel>Department (optional)</FormLabel>
              <Input value={form.department} onChange={setField('department')} />
            </FormControl>
            <FormControl isRequired gridColumn={{ md: 'span 3' }}>
              <FormLabel>Cycle title</FormLabel>
              <Input value={form.displayTitle} onChange={setField('displayTitle')} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>Opens at</FormLabel>
              <Input type="datetime-local" value={form.opensAt} onChange={setField('opensAt')} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>Closes at</FormLabel>
              <Input type="datetime-local" value={form.closesAt} onChange={setField('closesAt')} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>Minimum term credits</FormLabel>
              <Input type="number" min="0" step="0.5" value={form.minimumTargetCredits} onChange={setField('minimumTargetCredits')} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>Maximum electives</FormLabel>
              <Input type="number" min="1" step="1" value={form.maximumElectiveCount} onChange={setField('maximumElectiveCount')} />
            </FormControl>
            <FormControl gridColumn={{ md: 'span 3' }}>
              <FormLabel>Tagged elective group rules (JSON)</FormLabel>
              <Textarea
                value={form.groupRules}
                onChange={setField('groupRules')}
                fontFamily="mono"
                rows={4}
              />
              <Text fontSize="sm" color="gray.600" mt={1}>
                Optional example: {'{"Category": {"minCount": 1, "maxCount": 2}}'}. Tags match the planning allocation category or attribute.
              </Text>
            </FormControl>
          </SimpleGrid>
          <Button mt={5} type="submit" bg={gradientBg} color="white" _hover={{ opacity: 0.9 }} isLoading={saving}>Create draft</Button>
        </Box>

        <Box bg="white" borderWidth="1px" borderRadius="xl" p={{ base: 4, md: 6 }}>
          <Heading size="md" mb={4}>Cycles</Heading>
          {loading ? <Spinner /> : cycles.length === 0 ? (
            <Text color="gray.600">No elective cycles have been created.</Text>
          ) : (
            <Box overflowX="auto">
              <Table size="sm">
                <Thead><Tr><Th>Cycle</Th><Th>Scope</Th><Th>Status</Th><Th>Window</Th><Th isNumeric>Submissions</Th><Th>Actions</Th></Tr></Thead>
                <Tbody>
                  {cycles.map((cycle) => (
                    <Tr key={cycle.id}>
                      <Td><Text fontWeight="semibold">{cycle.title}</Text><Text fontSize="xs" color="gray.500">{cycle.academicYear} · {cycle.semester}</Text></Td>
                      <Td>{cycle.batch} · {cycle.programLevel}{cycle.department ? ` · ${cycle.department}` : ''}</Td>
                      <Td><Badge>{cycle.status}</Badge></Td>
                      <Td>{new Date(cycle.opensAt).toLocaleString()}<br />to {new Date(cycle.closesAt).toLocaleString()}</Td>
                      <Td isNumeric>{cycle.submissions}</Td>
                      <Td>
                        <HStack>
                          {cycle.status === 'DRAFT' && <Button size="xs" bg={gradientBg} color="white" _hover={{ opacity: 0.9 }} onClick={() => cycleAction(cycle, 'publish')} isLoading={saving}>Publish</Button>}
                          {['PUBLISHED', 'OPEN'].includes(cycle.status) && <Button size="xs" onClick={() => cycleAction(cycle, 'pause')} isLoading={saving}>Pause</Button>}
                          {cycle.status === 'PAUSED' && <Button size="xs" onClick={() => cycleAction(cycle, 'resume')} isLoading={saving}>Resume</Button>}
                          {['PUBLISHED', 'OPEN', 'PAUSED'].includes(cycle.status) && <Button size="xs" colorScheme="red" variant="outline" onClick={() => cycleAction(cycle, 'close')} isLoading={saving}>Close</Button>}
                        </HStack>
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </Box>
          )}
        </Box>

        <Box bg="white" borderWidth="1px" borderRadius="xl" p={{ base: 4, md: 6 }}>
          <Heading size="md" mb={2}>Course-decision resolution queue</Heading>
          <Text color="gray.600" mb={4}>Options without an explicit ACTIVE or DROPPED course decision stay unavailable. Add the decision through Course Review before resolving the issue here.</Text>
          {issues.length === 0 ? (
            <Alert status="success"><AlertIcon />No unresolved course-decision issues.</Alert>
          ) : issues.map((issue) => (
            <HStack key={issue.id} justify="space-between" borderWidth="1px" borderRadius="md" p={3} mb={2} flexWrap="wrap">
              <Box>
                <Text fontWeight="semibold">{issue.courseCode} · {issue.batch} · {issue.semester}</Text>
                <Text fontSize="sm" color="gray.600">Planning cycle {issue.planningCycleId} · last seen {new Date(issue.lastSeenAt).toLocaleString()}</Text>
              </Box>
              <Button size="sm" bg={gradientBg} color="white" _hover={{ opacity: 0.9 }} onClick={() => resolveIssue(issue)} isLoading={saving}>Resolve after Course Review</Button>
            </HStack>
          ))}
        </Box>
      </Stack>
    </Container>
  )
}
