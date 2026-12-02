import { useCallback, useEffect, useState } from 'react'
import {
  Badge,
  Box,
  Button,
  Card,
  CardBody,
  Container,
  Drawer,
  DrawerBody,
  DrawerCloseButton,
  DrawerContent,
  DrawerHeader,
  DrawerOverlay,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Select,
  Spinner,
  Tab,
  Table,
  TabList,
  TabPanel,
  TabPanels,
  Tabs,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
  useDisclosure,
  useToast,
  VStack,
} from '@chakra-ui/react'
import { adminApi } from '../services/programChangeService'
import RequestReviewPanel from '../components/programChange/RequestReviewPanel'
import PoolEditor from '../components/programChange/PoolEditor'
import { pickDefaultPolicyId } from '../utils/defaultPolicy'
import PolicyStepEditor from '../components/programChange/PolicyStepEditor'

export default function ProgramChangeAdmin() {
  const toast = useToast()
  const [tabIndex, setTabIndex] = useState(0)

  // 1. Requests state
  const [requestsList, setRequestsList] = useState([])
  const [reqStatusFilter, setReqStatusFilter] = useState('')
  const [reqSearch, setReqSearch] = useState('')
  const [reqLoading, setReqLoading] = useState(false)
  const {
    isOpen: isReviewOpen,
    onOpen: onReviewOpen,
    onClose: onReviewClose,
  } = useDisclosure()
  const [selectedReqId, setSelectedReqId] = useState(null)

  // 2. Windows state
  const [windowsList, setWindowsList] = useState([])
  const [winLoading, setWinLoading] = useState(false)
  const {
    isOpen: isWinModalOpen,
    onOpen: onWinModalOpen,
    onClose: onWinModalClose,
  } = useDisclosure()
  const [editingWin, setEditingWin] = useState(null)
  const [winTitle, setWinTitle] = useState('')
  const [winAcadYear, setWinAcadYear] = useState('')
  const [winOpensAt, setWinOpensAt] = useState('')
  const [winClosesAt, setWinClosesAt] = useState('')
  const [winPolicyId, setWinPolicyId] = useState('')
  const [winStatus, setWinStatus] = useState('DRAFT')
  const [winSaveBusy, setWinSaveBusy] = useState(false)

  // 3. Approver Pools state
  const [poolsList, setPoolsList] = useState([])
  const [poolsLoading, setPoolsLoading] = useState(false)
  const {
    isOpen: isPoolModalOpen,
    onOpen: onPoolModalOpen,
    onClose: onPoolModalClose,
  } = useDisclosure()
  const [editingPool, setEditingPool] = useState(null)

  // 4. Policies state
  const [policiesList, setPoliciesList] = useState([])
  const [policiesLoading, setPoliciesLoading] = useState(false)
  const {
    isOpen: isPolicyModalOpen,
    onOpen: onPolicyModalOpen,
    onClose: onPolicyModalClose,
  } = useDisclosure()
  const [editingPolicy, setEditingPolicy] = useState(null)

  // Loaders
  const loadRequests = useCallback(async () => {
    setReqLoading(true)
    try {
      const data = await adminApi.listRequests({
        status: reqStatusFilter || undefined,
        q: reqSearch.trim() || undefined,
        limit: 100,
      })
      setRequestsList(data || [])
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || 'Failed to load requests',
      })
    } finally {
      setReqLoading(false)
    }
  }, [reqStatusFilter, reqSearch, toast])

  const loadWindows = useCallback(async () => {
    setWinLoading(true)
    try {
      const data = await adminApi.listWindows()
      setWindowsList(data || [])
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || 'Failed to load windows',
      })
    } finally {
      setWinLoading(false)
    }
  }, [toast])

  const loadPools = useCallback(async () => {
    setPoolsLoading(true)
    try {
      const data = await adminApi.listPools()
      setPoolsList(data || [])
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || 'Failed to load pools',
      })
    } finally {
      setPoolsLoading(false)
    }
  }, [toast])

  const loadPolicies = useCallback(async () => {
    setPoliciesLoading(true)
    try {
      const data = await adminApi.listPolicies()
      setPoliciesList(data || [])
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || 'Failed to load policies',
      })
    } finally {
      setPoliciesLoading(false)
    }
  }, [toast])

  useEffect(() => {
    if (tabIndex === 0) loadRequests()
    if (tabIndex === 1) {
      loadWindows()
      loadPolicies()
    }
    if (tabIndex === 2) loadPools()
    if (tabIndex === 3) {
      loadPolicies()
      loadPools()
    }
  }, [tabIndex, loadRequests, loadWindows, loadPools, loadPolicies])

  // Window Form Actions
  const openNewWindowModal = () => {
    setEditingWin(null)
    setWinTitle('')
    setWinAcadYear('2026-27')
    setWinOpensAt('')
    setWinClosesAt('')
    setWinPolicyId(pickDefaultPolicyId(policiesList))
    setWinStatus('DRAFT')
    onWinModalOpen()
  }

  const openEditWindowModal = (w) => {
    setEditingWin(w)
    setWinTitle(w.title || '')
    setWinAcadYear(w.academicYear || '')
    setWinOpensAt(w.opensAt ? new Date(w.opensAt).toISOString().slice(0, 16) : '')
    setWinClosesAt(w.closesAt ? new Date(w.closesAt).toISOString().slice(0, 16) : '')
    setWinPolicyId(w.policyId || '')
    setWinStatus(w.status || 'DRAFT')
    onWinModalOpen()
  }

  const handleSaveWindow = async (e) => {
    e.preventDefault()
    if (!winTitle.trim() || !winAcadYear.trim() || !winOpensAt || !winClosesAt || !winPolicyId) {
      toast({ status: 'warning', title: 'Please fill all required window fields' })
      return
    }

    setWinSaveBusy(true)
    try {
      // The create endpoint rejects unknown fields (new windows always start as DRAFT),
      // so `status` is only sent when editing.
      const body = {
        title: winTitle.trim(),
        academicYear: winAcadYear.trim(),
        opensAt: new Date(winOpensAt).toISOString(),
        closesAt: new Date(winClosesAt).toISOString(),
        policyId: winPolicyId,
      }
      if (editingWin) {
        await adminApi.updateWindow(editingWin.id, { ...body, status: winStatus })
        toast({ status: 'success', title: 'Window updated successfully' })
      } else {
        await adminApi.createWindow(body)
        toast({ status: 'success', title: 'Window created successfully' })
      }
      onWinModalClose()
      loadWindows()
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || err?.message || 'Failed to save window',
      })
    } finally {
      setWinSaveBusy(false)
    }
  }

  return (
    <Container maxW="7xl" py={8}>
      <VStack spacing={6} align="stretch">
        <Box>
          <Heading size="lg" color="blue.900">
            Program Change Administration
          </Heading>
          <Text fontSize="sm" color="gray.600" mt={1}>
            Configure approver pools, approval policies, submission windows, and review student requests.
          </Text>
        </Box>

        <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200">
          <CardBody p={0}>
            <Tabs
              index={tabIndex}
              onChange={(index) => setTabIndex(index)}
              colorScheme="blue"
              isLazy
            >
              <TabList px={6} pt={4}>
                <Tab fontWeight="semibold">Requests</Tab>
                <Tab fontWeight="semibold">Submission Windows</Tab>
                <Tab fontWeight="semibold">Approver Pools</Tab>
                <Tab fontWeight="semibold">Approval Policies</Tab>
              </TabList>

              <TabPanels>
                {/* TAB 1: REQUESTS */}
                <TabPanel px={6} py={6}>
                  <VStack spacing={4} align="stretch">
                    <HStack spacing={4} wrap="wrap">
                      <FormControl maxW="200px">
                        <Select
                          size="sm"
                          value={reqStatusFilter}
                          onChange={(e) => setReqStatusFilter(e.target.value)}
                        >
                          <option value="">All Statuses</option>
                          <option value="PENDING">PENDING</option>
                          <option value="APPROVED">APPROVED</option>
                          <option value="REJECTED">REJECTED</option>
                          <option value="WITHDRAWN">WITHDRAWN</option>
                          <option value="APPLIED">APPLIED</option>
                        </Select>
                      </FormControl>
                      <FormControl maxW="300px">
                        <Input
                          size="sm"
                          placeholder="Search student ID, name, request no..."
                          value={reqSearch}
                          onChange={(e) => setReqSearch(e.target.value)}
                        />
                      </FormControl>
                      <Button size="sm" colorScheme="blue" onClick={loadRequests}>
                        Filter
                      </Button>
                    </HStack>

                    {reqLoading ? (
                      <Flex justify="center" py={12}>
                        <Spinner size="lg" color="blue.500" />
                      </Flex>
                    ) : requestsList.length === 0 ? (
                      <Flex justify="center" py={12}>
                        <Text color="gray.500" fontStyle="italic">
                          No requests found matching criteria.
                        </Text>
                      </Flex>
                    ) : (
                      <Box overflowX="auto">
                        <Table size="sm" variant="simple">
                          <Thead bg="gray.50">
                            <Tr>
                              <Th>Request No</Th>
                              <Th>Student</Th>
                              <Th>Batch</Th>
                              <Th>Change Type</Th>
                              <Th>Status</Th>
                              <Th>Submitted</Th>
                              <Th>Action</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {requestsList.map((req) => (
                              <Tr
                                key={req.id}
                                _hover={{ bg: 'blue.50', cursor: 'pointer' }}
                                onClick={() => {
                                  setSelectedReqId(req.id)
                                  onReviewOpen()
                                }}
                              >
                                <Td fontWeight="bold" color="blue.600">
                                  {req.requestNo}
                                </Td>
                                <Td>
                                  <Text fontWeight="semibold">{req.studentName || '—'}</Text>
                                  <Text fontSize="xs" color="gray.500">
                                    {req.studentId}
                                  </Text>
                                </Td>
                                <Td>{req.batch}</Td>
                                <Td>
                                  <Badge>{req.changeType}</Badge>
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
                                <Td fontSize="xs">
                                  {new Date(req.submittedAt).toLocaleDateString()}
                                </Td>
                                <Td>
                                  <Button
                                    size="xs"
                                    colorScheme="blue"
                                    variant="ghost"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSelectedReqId(req.id)
                                      onReviewOpen()
                                    }}
                                  >
                                    View
                                  </Button>
                                </Td>
                              </Tr>
                            ))}
                          </Tbody>
                        </Table>
                      </Box>
                    )}
                  </VStack>
                </TabPanel>

                {/* TAB 2: WINDOWS */}
                <TabPanel px={6} py={6}>
                  <VStack spacing={4} align="stretch">
                    <Flex justify="space-between" align="center">
                      <Heading size="sm">Submission Windows</Heading>
                      <Button size="sm" colorScheme="blue" onClick={openNewWindowModal}>
                        + Create Window
                      </Button>
                    </Flex>

                    {winLoading ? (
                      <Flex justify="center" py={12}>
                        <Spinner size="lg" color="blue.500" />
                      </Flex>
                    ) : windowsList.length === 0 ? (
                      <Flex justify="center" py={12}>
                        <Text color="gray.500" fontStyle="italic">
                          No submission windows configured yet.
                        </Text>
                      </Flex>
                    ) : (
                      <Box overflowX="auto">
                        <Table size="sm" variant="simple">
                          <Thead bg="gray.50">
                            <Tr>
                              <Th>Title</Th>
                              <Th>Academic Year</Th>
                              <Th>Policy</Th>
                              <Th>Opens At</Th>
                              <Th>Closes At</Th>
                              <Th>Status</Th>
                              <Th>Action</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {windowsList.map((win) => (
                              <Tr key={win.id}>
                                <Td fontWeight="bold">{win.title}</Td>
                                <Td>{win.academicYear}</Td>
                                <Td>{win.policyName}</Td>
                                <Td fontSize="xs">{new Date(win.opensAt).toLocaleString()}</Td>
                                <Td fontSize="xs">{new Date(win.closesAt).toLocaleString()}</Td>
                                <Td>
                                  <Badge
                                    colorScheme={
                                      win.status === 'OPEN'
                                        ? 'green'
                                        : win.status === 'CLOSED'
                                        ? 'red'
                                        : 'gray'
                                    }
                                  >
                                    {win.status}
                                  </Badge>
                                </Td>
                                <Td>
                                  <Button size="xs" variant="outline" onClick={() => openEditWindowModal(win)}>
                                    Edit
                                  </Button>
                                </Td>
                              </Tr>
                            ))}
                          </Tbody>
                        </Table>
                      </Box>
                    )}
                  </VStack>
                </TabPanel>

                {/* TAB 3: APPROVER POOLS */}
                <TabPanel px={6} py={6}>
                  <VStack spacing={4} align="stretch">
                    <Flex justify="space-between" align="center">
                      <Heading size="sm">Approver Pools</Heading>
                      <Button
                        size="sm"
                        colorScheme="blue"
                        onClick={() => {
                          setEditingPool(null)
                          onPoolModalOpen()
                        }}
                      >
                        + Create Pool
                      </Button>
                    </Flex>

                    {poolsLoading ? (
                      <Flex justify="center" py={12}>
                        <Spinner size="lg" color="blue.500" />
                      </Flex>
                    ) : poolsList.length === 0 ? (
                      <Flex justify="center" py={12}>
                        <Text color="gray.500" fontStyle="italic">
                          No approver pools created yet.
                        </Text>
                      </Flex>
                    ) : (
                      <Box overflowX="auto">
                        <Table size="sm" variant="simple">
                          <Thead bg="gray.50">
                            <Tr>
                              <Th>Name</Th>
                              <Th>Description</Th>
                              <Th isNumeric>Members</Th>
                              <Th>Action</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {poolsList.map((p) => (
                              <Tr key={p.id}>
                                <Td fontWeight="bold">{p.name}</Td>
                                <Td color="gray.600">{p.description || '—'}</Td>
                                <Td isNumeric>
                                  <Badge colorScheme="purple">{p.memberCount} members</Badge>
                                </Td>
                                <Td>
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    onClick={() => {
                                      setEditingPool(p)
                                      onPoolModalOpen()
                                    }}
                                  >
                                    Edit
                                  </Button>
                                </Td>
                              </Tr>
                            ))}
                          </Tbody>
                        </Table>
                      </Box>
                    )}
                  </VStack>
                </TabPanel>

                {/* TAB 4: APPROVAL POLICIES */}
                <TabPanel px={6} py={6}>
                  <VStack spacing={4} align="stretch">
                    <Flex justify="space-between" align="center">
                      <Heading size="sm">Approval Policies</Heading>
                      <Button
                        size="sm"
                        colorScheme="blue"
                        onClick={() => {
                          setEditingPolicy(null)
                          onPolicyModalOpen()
                        }}
                      >
                        + Create Policy
                      </Button>
                    </Flex>

                    {policiesLoading ? (
                      <Flex justify="center" py={12}>
                        <Spinner size="lg" color="blue.500" />
                      </Flex>
                    ) : policiesList.length === 0 ? (
                      <Flex justify="center" py={12}>
                        <Text color="gray.500" fontStyle="italic">
                          No approval policies configured yet.
                        </Text>
                      </Flex>
                    ) : (
                      <Box overflowX="auto">
                        <Table size="sm" variant="simple">
                          <Thead bg="gray.50">
                            <Tr>
                              <Th>Name</Th>
                              <Th>Description</Th>
                              <Th isNumeric>Steps</Th>
                              <Th>Action</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {policiesList.map((pol) => (
                              <Tr key={pol.id}>
                                <Td fontWeight="bold">{pol.name}</Td>
                                <Td color="gray.600">{pol.description || '—'}</Td>
                                <Td isNumeric>
                                  <Badge colorScheme="blue">{pol.steps?.length || 0} steps</Badge>
                                </Td>
                                <Td>
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    onClick={() => {
                                      setEditingPolicy(pol)
                                      onPolicyModalOpen()
                                    }}
                                  >
                                    Edit Steps
                                  </Button>
                                </Td>
                              </Tr>
                            ))}
                          </Tbody>
                        </Table>
                      </Box>
                    )}
                  </VStack>
                </TabPanel>
              </TabPanels>
            </Tabs>
          </CardBody>
        </Card>
      </VStack>

      {/* Admin Request Review Drawer */}
      <Drawer isOpen={isReviewOpen} placement="right" size="xl" onClose={onReviewClose}>
        <DrawerOverlay />
        <DrawerContent maxW="900px">
          <DrawerCloseButton />
          <DrawerHeader borderBottomWidth="1px">Request Details & Administration</DrawerHeader>
          <DrawerBody py={6}>
            {selectedReqId && (
              <RequestReviewPanel
                requestId={selectedReqId}
                isAdmin
                onApplied={() => {
                  loadRequests()
                }}
              />
            )}
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      {/* Create / Edit Window Modal */}
      <Modal isOpen={isWinModalOpen} onClose={onWinModalClose}>
        <ModalOverlay />
        <ModalContent>
          <form onSubmit={handleSaveWindow}>
            <ModalHeader>{editingWin ? 'Edit Window' : 'Create Submission Window'}</ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              <VStack spacing={4} align="stretch">
                <FormControl isRequired>
                  <FormLabel fontSize="sm">Window Title</FormLabel>
                  <Input
                    placeholder="e.g. Monsoon 2026 Major/Minor Change Window"
                    value={winTitle}
                    onChange={(e) => setWinTitle(e.target.value)}
                    autoFocus
                  />
                </FormControl>
                <FormControl isRequired>
                  <FormLabel fontSize="sm">Academic Year (YYYY-YY)</FormLabel>
                  <Input
                    placeholder="2026-27"
                    value={winAcadYear}
                    onChange={(e) => setWinAcadYear(e.target.value)}
                  />
                </FormControl>
                <FormControl isRequired>
                  <FormLabel fontSize="sm">Opens At</FormLabel>
                  <Input
                    type="datetime-local"
                    value={winOpensAt}
                    onChange={(e) => setWinOpensAt(e.target.value)}
                  />
                </FormControl>
                <FormControl isRequired>
                  <FormLabel fontSize="sm">Closes At</FormLabel>
                  <Input
                    type="datetime-local"
                    value={winClosesAt}
                    onChange={(e) => setWinClosesAt(e.target.value)}
                  />
                </FormControl>
                <FormControl isRequired>
                  <FormLabel fontSize="sm">Approval Policy</FormLabel>
                  <Select
                    value={winPolicyId}
                    onChange={(e) => setWinPolicyId(e.target.value)}
                  >
                    {policiesList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </FormControl>
                {editingWin && (
                  <FormControl isRequired>
                    <FormLabel fontSize="sm">Status</FormLabel>
                    <Select
                      value={winStatus}
                      onChange={(e) => setWinStatus(e.target.value)}
                    >
                      <option value="DRAFT">DRAFT</option>
                      <option value="OPEN">OPEN</option>
                      <option value="CLOSED">CLOSED</option>
                    </Select>
                  </FormControl>
                )}
              </VStack>
            </ModalBody>
            <ModalFooter>
              <Button variant="ghost" mr={3} onClick={onWinModalClose}>
                Cancel
              </Button>
              <Button type="submit" colorScheme="blue" isLoading={winSaveBusy}>
                {editingWin ? 'Save Window' : 'Create Window'}
              </Button>
            </ModalFooter>
          </form>
        </ModalContent>
      </Modal>

      {/* Pool Editor Modal */}
      <PoolEditor
        isOpen={isPoolModalOpen}
        onClose={onPoolModalClose}
        pool={editingPool}
        onSaved={loadPools}
      />

      {/* Policy Editor Modal */}
      <PolicyStepEditor
        isOpen={isPolicyModalOpen}
        onClose={onPolicyModalClose}
        policy={editingPolicy}
        pools={poolsList}
        onSaved={loadPolicies}
      />
    </Container>
  )
}
