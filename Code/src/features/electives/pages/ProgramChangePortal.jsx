import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Container,
  Flex,
  FormControl,
  FormHelperText,
  FormLabel,
  Heading,
  HStack,
  Image,
  Radio,
  RadioGroup,
  Select,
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
  useDisclosure,
  useToast,
  VStack,
  AlertDialog,
  AlertDialogBody,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogContent,
  AlertDialogOverlay,
} from '@chakra-ui/react'
import { useRef } from 'react'
import { getSessionToken, clearSessionToken } from '../utils/electivesSessionToken'
import { studentApi, messageFromError } from '../utils/programChangeApi'
import StudentLogin from '../components/programChange/StudentLogin'
import StudentSnapshotCard from '../components/programChange/StudentSnapshotCard'
import CreditsBreakdown from '../components/programChange/CreditsBreakdown'
import ProgramPlanTable from '../components/programChange/ProgramPlanTable'
import ApprovalTimeline from '../components/programChange/ApprovalTimeline'

// Same look as the Sports MasterClass / Attendance Boost landing page (navy gradient, gold rule, FLAME logo).
const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #1e40af 50%, #2563EB 100%)'

export default function ProgramChangePortal() {
  const toast = useToast()
  // States: 'loading' | 'login' | 'home' | 'form' | 'detail'
  const [viewState, setViewState] = useState('loading')
  const [windowInfo, setWindowInfo] = useState(null)
  const [snapshot, setSnapshot] = useState(null)
  const [pendingRequestId, setPendingRequestId] = useState(null)
  const [pastRequests, setPastRequests] = useState([])

  // Options & Form state
  const [catalogueOptions, setCatalogueOptions] = useState({ majors: [], minors: [], currentYear: null })
  const [changeType, setChangeType] = useState('MAJOR')
  const [requestedMajor, setRequestedMajor] = useState('')
  const [requestedMinor, setRequestedMinor] = useState('')
  const [reason, setReason] = useState('')
  const [understood, setUnderstood] = useState(false)
  const [previewProposal, setPreviewProposal] = useState(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [submitBusy, setSubmitBusy] = useState(false)

  // Detail state
  const [selectedRequestId, setSelectedRequestId] = useState(null)
  const [requestDetail, setRequestDetail] = useState(null)
  const [detailBusy, setDetailBusy] = useState(false)
  const [withdrawBusy, setWithdrawBusy] = useState(false)

  // Withdraw confirm dialog
  const { isOpen: isWithdrawOpen, onOpen: onWithdrawOpen, onClose: onWithdrawClose } = useDisclosure()
  const cancelRef = useRef()

  const handleApiError = useCallback(
    (err) => {
      if (err?.response?.status === 401) {
        clearSessionToken()
        setViewState('login')
        toast({ status: 'warning', title: 'Session expired. Please sign in again.' })
        return true
      }
      toast({ status: 'error', title: messageFromError(err), isClosable: true })
      return false
    },
    [toast]
  )

  const loadHomeData = useCallback(async () => {
    setViewState('loading')
    try {
      const meData = await studentApi.me()
      setWindowInfo(meData.window)
      setSnapshot(meData.snapshot)
      setPendingRequestId(meData.pendingRequestId)

      const requests = await studentApi.list()
      setPastRequests(requests)
      setViewState('home')
    } catch (err) {
      if (!handleApiError(err)) {
        setViewState('login')
      }
    }
  }, [handleApiError])

  useEffect(() => {
    const token = getSessionToken()
    if (!token) {
      setViewState('login')
    } else {
      loadHomeData()
    }
  }, [loadHomeData])

  const openForm = async () => {
    try {
      const opts = await studentApi.options()
      setCatalogueOptions(opts)
      setChangeType('MAJOR')
      setRequestedMajor('')
      setRequestedMinor('')
      setReason('')
      setUnderstood(false)
      setPreviewProposal(null)
      setViewState('form')
    } catch (err) {
      handleApiError(err)
    }
  }

  const handlePreview = async () => {
    setPreviewBusy(true)
    try {
      const body = {
        changeType,
        requestedMajor: changeType !== 'MINOR' ? requestedMajor || null : null,
        requestedMinor: changeType !== 'MAJOR' ? requestedMinor || null : null,
      }
      const data = await studentApi.preview(body)
      setPreviewProposal(data.proposal)
    } catch (err) {
      handleApiError(err)
    } finally {
      setPreviewBusy(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (reason.trim().length < 10 || reason.trim().length > 2000) {
      toast({ status: 'warning', title: 'Reason must be between 10 and 2000 characters' })
      return
    }
    if (!understood) {
      toast({ status: 'warning', title: 'Please accept the declaration checkbox' })
      return
    }
    setSubmitBusy(true)
    try {
      const body = {
        changeType,
        requestedMajor: changeType !== 'MINOR' ? requestedMajor || null : null,
        requestedMinor: changeType !== 'MAJOR' ? requestedMinor || null : null,
        reason: reason.trim(),
      }
      const res = await studentApi.create(body)
      toast({ status: 'success', title: `Request ${res.requestNo} submitted successfully!` })
      openDetail(res.id)
    } catch (err) {
      handleApiError(err)
    } finally {
      setSubmitBusy(false)
    }
  }

  const openDetail = async (id) => {
    setSelectedRequestId(id)
    setDetailBusy(true)
    setViewState('detail')
    try {
      const detail = await studentApi.get(id)
      setRequestDetail(detail)
    } catch (err) {
      handleApiError(err)
    } finally {
      setDetailBusy(false)
    }
  }

  const handleWithdraw = async () => {
    if (!selectedRequestId) return
    setWithdrawBusy(true)
    try {
      await studentApi.withdraw(selectedRequestId)
      toast({ status: 'info', title: 'Request withdrawn' })
      onWithdrawClose()
      const updated = await studentApi.get(selectedRequestId)
      setRequestDetail(updated)
    } catch (err) {
      handleApiError(err)
    } finally {
      setWithdrawBusy(false)
    }
  }

  const handleSignOut = () => {
    clearSessionToken()
    setViewState('login')
  }

  return (
    <Box minH="100vh" bg="#f8fafc">
      {/* Top banner: FLAME branding, same as the Sports Boost landing page */}
      <Box
        bg={gradientBg}
        color="white"
        pt={{ base: 6, md: 8 }}
        pb={{ base: viewState === 'login' ? 12 : 8, md: viewState === 'login' ? 14 : 10 }}
        px={4}
        borderBottom="4px solid"
        borderBottomColor="#f2c14e"
        boxShadow="0 4px 20px rgba(30, 58, 138, 0.15)"
      >
        <Container maxW="6xl">
          <Flex justify="space-between" align="center" wrap="wrap" gap={3}>
            <Box textAlign={viewState === 'login' ? 'center' : 'left'} flex="1" minW="260px">
              <HStack justify={viewState === 'login' ? 'center' : 'flex-start'} spacing={3} mb={2}>
                <Box bg="white" boxSize="44px" borderRadius="md" display="flex" alignItems="center" justifyContent="center" p={1} boxShadow="sm">
                  <Image src="/Images/FLAME.png" alt="FLAME Logo" maxW="100%" maxH="100%" objectFit="contain" fallback={<Box />} />
                </Box>
                <Text fontSize="lg" fontWeight="black" letterSpacing="tight">FLAME UNIVERSITY</Text>
              </HStack>
              <Badge bg="#f2c14e" color="blue.950" px={2.5} py={0.5} borderRadius="full" fontSize="9px" fontWeight="extrabold">
                PROGRAM CHANGE PORTAL
              </Badge>
              <Heading size="lg" mt={2} fontWeight="extrabold">Program Change Portal</Heading>
              <Text fontSize="xs" color="blue.100" mt={1}>
                Request a change of Major, Minor, or both
              </Text>
            </Box>
            {viewState !== 'loading' && viewState !== 'login' && (
              <Button size="sm" variant="outline" colorScheme="whiteAlpha" onClick={handleSignOut}>
                Sign Out
              </Button>
            )}
          </Flex>
        </Container>
      </Box>

      <Container maxW="6xl" py={8} mt={viewState === 'login' ? -8 : 0}>
        {viewState === 'loading' && (
          <Flex justify="center" align="center" py={20}>
            <Spinner size="xl" color="blue.500" thickness="4px" />
          </Flex>
        )}

        {viewState === 'login' && <StudentLogin onSignedIn={loadHomeData} />}

        {viewState === 'home' && (
          <VStack spacing={6} align="stretch">
            {/* Window Banner */}
            {!windowInfo ? (
              <Alert status="warning" borderRadius="lg">
                <AlertIcon />
                Program change requests are currently closed.
              </Alert>
            ) : (
              <Alert status="info" borderRadius="lg">
                <AlertIcon />
                <Box>
                  <Text fontWeight="bold">Submission Window Open: {windowInfo.title}</Text>
                  <Text fontSize="xs">
                    Closes at {new Date(windowInfo.closesAt).toLocaleString()} ({windowInfo.academicYear})
                  </Text>
                </Box>
              </Alert>
            )}

            {/* Student Snapshot & Credits */}
            {snapshot && (
              <>
                <StudentSnapshotCard snapshot={snapshot} />
                <CreditsBreakdown credits={snapshot.credits} />
              </>
            )}

            {/* Raise Request Action Card */}
            <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200">
              <CardBody>
                <Flex justify="space-between" align="center" wrap="wrap" gap={4}>
                  <Box>
                    <Heading size="sm" color="gray.800">
                      Submit a New Change Request
                    </Heading>
                    <Text fontSize="sm" color="gray.500" mt={1}>
                      {pendingRequestId
                        ? 'You already have an active request currently under review.'
                        : !windowInfo
                        ? 'Requests can only be submitted during an open window.'
                        : 'Explore options and preview what courses you would study before submitting.'}
                    </Text>
                  </Box>
                  {pendingRequestId ? (
                    <Button colorScheme="blue" variant="outline" onClick={() => openDetail(pendingRequestId)}>
                      View Pending Request
                    </Button>
                  ) : (
                    <Button colorScheme="blue" isDisabled={!windowInfo} onClick={openForm}>
                      Raise a request
                    </Button>
                  )}
                </Flex>
              </CardBody>
            </Card>

            {/* Past Requests Table */}
            <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200">
              <CardHeader pb={2}>
                <Heading size="sm" color="gray.800">
                  My Requests
                </Heading>
              </CardHeader>
              <CardBody>
                {pastRequests.length === 0 ? (
                  <Text fontSize="sm" color="gray.500" fontStyle="italic">
                    No requests found.
                  </Text>
                ) : (
                  <Box overflowX="auto">
                    <Table size="sm" variant="simple">
                      <Thead bg="gray.50">
                        <Tr>
                          <Th>Request No</Th>
                          <Th>Type</Th>
                          <Th>Requested</Th>
                          <Th>Status</Th>
                          <Th>Submitted</Th>
                          <Th>Action</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {pastRequests.map((req) => (
                          <Tr key={req.id}>
                            <Td fontWeight="bold" color="blue.600">
                              {req.requestNo}
                            </Td>
                            <Td>{req.changeType}</Td>
                            <Td>
                              {req.requestedMajor && (
                                <Text fontSize="xs">Major: {req.requestedMajor}</Text>
                              )}
                              {req.requestedMinor && (
                                <Text fontSize="xs">Minor: {req.requestedMinor}</Text>
                              )}
                            </Td>
                            <Td>
                              <Badge
                                colorScheme={
                                  req.status === 'APPROVED'
                                    ? 'green'
                                    : req.status === 'REJECTED'
                                    ? 'red'
                                    : req.status === 'APPLIED'
                                    ? 'purple'
                                    : req.status === 'WITHDRAWN'
                                    ? 'orange'
                                    : 'blue'
                                }
                              >
                                {req.status}
                              </Badge>
                            </Td>
                            <Td fontSize="xs">{new Date(req.submittedAt).toLocaleDateString()}</Td>
                            <Td>
                              <Button size="xs" colorScheme="blue" variant="ghost" onClick={() => openDetail(req.id)}>
                                View
                              </Button>
                            </Td>
                          </Tr>
                        ))}
                      </Tbody>
                    </Table>
                  </Box>
                )}
              </CardBody>
            </Card>
          </VStack>
        )}

        {/* View State: FORM */}
        {viewState === 'form' && (
          <VStack spacing={6} align="stretch">
            <HStack justify="space-between">
              <Button size="sm" variant="ghost" onClick={() => setViewState('home')}>
                ← Back to Portal Home
              </Button>
              <Heading size="md" color="gray.800">
                Raise Program Change Request
              </Heading>
            </HStack>

            <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200">
              <CardBody>
                <form onSubmit={handleSubmit}>
                  <VStack spacing={5} align="stretch">
                    <FormControl as="fieldset" isRequired>
                      <FormLabel as="legend" fontWeight="bold">
                        What would you like to change?
                      </FormLabel>
                      <RadioGroup
                        value={changeType}
                        onChange={(val) => {
                          setChangeType(val)
                          setPreviewProposal(null)
                        }}
                      >
                        <Stack direction={{ base: 'column', sm: 'row' }} spacing={5}>
                          <Radio value="MAJOR">Change Major Only</Radio>
                          <Radio value="MINOR">Change Minor Only</Radio>
                          <Radio value="MAJOR_AND_MINOR">Change Both Major & Minor</Radio>
                        </Stack>
                      </RadioGroup>
                    </FormControl>

                    {(changeType === 'MAJOR' || changeType === 'MAJOR_AND_MINOR') && (
                      <FormControl isRequired>
                        <FormLabel fontWeight="bold" fontSize="sm">
                          Select New Major
                        </FormLabel>
                        <Select
                          placeholder="Select requested major..."
                          value={requestedMajor}
                          onChange={(e) => {
                            setRequestedMajor(e.target.value)
                            setPreviewProposal(null)
                          }}
                        >
                          {catalogueOptions.majors.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </Select>
                      </FormControl>
                    )}

                    {(changeType === 'MINOR' || changeType === 'MAJOR_AND_MINOR') && (
                      <FormControl isRequired>
                        <FormLabel fontWeight="bold" fontSize="sm">
                          Select New Minor
                        </FormLabel>
                        <Select
                          placeholder="Select requested minor..."
                          value={requestedMinor}
                          onChange={(e) => {
                            setRequestedMinor(e.target.value)
                            setPreviewProposal(null)
                          }}
                        >
                          {catalogueOptions.minors.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </Select>
                      </FormControl>
                    )}

                    <Box pt={2}>
                      <Button
                        colorScheme="teal"
                        variant="outline"
                        isLoading={previewBusy}
                        loadingText="Loading course plan..."
                        isDisabled={
                          (changeType !== 'MINOR' && !requestedMajor) ||
                          (changeType !== 'MAJOR' && !requestedMinor)
                        }
                        onClick={handlePreview}
                      >
                        Show what I would study
                      </Button>
                    </Box>

                    {previewProposal && (
                      <Box pt={4}>
                        {previewProposal.major && <ProgramPlanTable plan={previewProposal.major} />}
                        {previewProposal.minor && <ProgramPlanTable plan={previewProposal.minor} />}
                      </Box>
                    )}

                    <FormControl isRequired>
                      <FormLabel fontWeight="bold" fontSize="sm">
                        Reason for Request
                      </FormLabel>
                      <Textarea
                        placeholder="Please explain why you want to change your program (10–2000 characters)..."
                        rows={4}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={2000}
                      />
                      <FormHelperText textAlign="right" fontSize="xs">
                        {reason.length} / 2000 characters (minimum 10)
                      </FormHelperText>
                    </FormControl>

                    <Checkbox
                      isChecked={understood}
                      onChange={(e) => setUnderstood(e.target.checked)}
                      colorScheme="blue"
                    >
                      <Text fontSize="sm">
                        I understand this is a request and my record is not changed until approved and applied.
                      </Text>
                    </Checkbox>

                    <HStack justify="flex-end" spacing={4} pt={4}>
                      <Button variant="ghost" onClick={() => setViewState('home')}>
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        colorScheme="blue"
                        isLoading={submitBusy}
                        loadingText="Submitting..."
                        isDisabled={
                          !understood ||
                          reason.trim().length < 10 ||
                          (changeType !== 'MINOR' && !requestedMajor) ||
                          (changeType !== 'MAJOR' && !requestedMinor)
                        }
                      >
                        Submit Request
                      </Button>
                    </HStack>
                  </VStack>
                </form>
              </CardBody>
            </Card>
          </VStack>
        )}

        {/* View State: DETAIL */}
        {viewState === 'detail' && (
          <VStack spacing={6} align="stretch">
            <HStack justify="space-between" align="center">
              <Button size="sm" variant="ghost" onClick={() => loadHomeData()}>
                ← Back to My Requests
              </Button>
              {requestDetail && requestDetail.status === 'PENDING' && (
                <Button size="sm" colorScheme="red" variant="outline" onClick={onWithdrawOpen}>
                  Withdraw Request
                </Button>
              )}
            </HStack>

            {detailBusy && !requestDetail ? (
              <Flex justify="center" py={12}>
                <Spinner size="lg" color="blue.500" />
              </Flex>
            ) : requestDetail ? (
              <>
                <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200">
                  <CardHeader pb={2}>
                    <HStack justify="space-between" align="center" wrap="wrap">
                      <Box>
                        <Heading size="md" color="blue.800">
                          Request: {requestDetail.requestNo}
                        </Heading>
                        <Text fontSize="xs" color="gray.500" mt={1}>
                          Submitted on {new Date(requestDetail.submittedAt).toLocaleString()}
                        </Text>
                      </Box>
                      <Badge
                        fontSize="1em"
                        px={3}
                        py={1}
                        borderRadius="md"
                        colorScheme={
                          requestDetail.status === 'APPROVED'
                            ? 'green'
                            : requestDetail.status === 'REJECTED'
                            ? 'red'
                            : requestDetail.status === 'APPLIED'
                            ? 'purple'
                            : requestDetail.status === 'WITHDRAWN'
                            ? 'orange'
                            : 'blue'
                        }
                      >
                        {requestDetail.status}
                      </Badge>
                    </HStack>
                  </CardHeader>
                  <CardBody>
                    <VStack align="stretch" spacing={3}>
                      <Box bg="gray.50" p={3} borderRadius="md">
                        <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">
                          Requested Change ({requestDetail.changeType})
                        </Text>
                        <Text fontSize="sm" mt={1}>
                          {requestDetail.requestedMajor && (
                            <span>
                              <strong>New Major:</strong> {requestDetail.requestedMajor}{' '}
                            </span>
                          )}
                          {requestDetail.requestedMinor && (
                            <span>
                              <strong>New Minor:</strong> {requestDetail.requestedMinor}
                            </span>
                          )}
                        </Text>
                      </Box>
                      <Box bg="gray.50" p={3} borderRadius="md">
                        <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">
                          Reason Provided
                        </Text>
                        <Text fontSize="sm" mt={1} whiteSpace="pre-wrap">
                          {requestDetail.reason}
                        </Text>
                      </Box>
                    </VStack>
                  </CardBody>
                </Card>

                {/* Timeline */}
                <ApprovalTimeline steps={requestDetail.steps} status={requestDetail.status} />

                {/* Frozen Snapshot and Proposal */}
                <Heading size="sm" color="gray.700" mt={4}>
                  Frozen Academic Snapshot at Time of Request
                </Heading>
                <StudentSnapshotCard snapshot={requestDetail.snapshot} />
                <CreditsBreakdown credits={requestDetail.snapshot?.credits} />

                <Heading size="sm" color="gray.700" mt={4}>
                  Proposed Program Plans
                </Heading>
                {requestDetail.proposal?.major && <ProgramPlanTable plan={requestDetail.proposal.major} />}
                {requestDetail.proposal?.minor && <ProgramPlanTable plan={requestDetail.proposal.minor} />}
              </>
            ) : null}
          </VStack>
        )}
      </Container>

      {/* Withdraw confirmation dialog */}
      <AlertDialog isOpen={isWithdrawOpen} leastDestructiveRef={cancelRef} onClose={onWithdrawClose}>
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader fontSize="lg" fontWeight="bold">
              Withdraw Request
            </AlertDialogHeader>
            <AlertDialogBody>
              Are you sure you want to withdraw this program change request? This action cannot be undone.
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={cancelRef} onClick={onWithdrawClose}>
                Cancel
              </Button>
              <Button colorScheme="red" onClick={handleWithdraw} ml={3} isLoading={withdrawBusy}>
                Confirm Withdraw
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </Box>
  )
}
