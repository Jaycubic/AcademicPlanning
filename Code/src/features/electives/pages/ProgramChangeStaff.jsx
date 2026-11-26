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
  Heading,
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
import { staffApi } from '../services/programChangeService'
import RequestReviewPanel from '../components/programChange/RequestReviewPanel'

export default function ProgramChangeStaff() {
  const toast = useToast()
  const [tabIndex, setTabIndex] = useState(0) // 0 = mine, 1 = voted
  const [mineList, setMineList] = useState([])
  const [votedList, setVotedList] = useState([])
  const [loading, setLoading] = useState(true)

  // Drawer review state
  const { isOpen, onOpen, onClose } = useDisclosure()
  const [selectedRequestId, setSelectedRequestId] = useState(null)

  const loadInbox = useCallback(async () => {
    setLoading(true)
    try {
      const scope = tabIndex === 0 ? 'mine' : 'voted'
      const items = await staffApi.inbox(scope)
      if (tabIndex === 0) {
        setMineList(items || [])
      } else {
        setVotedList(items || [])
      }
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || err?.message || 'Failed to load requests',
      })
    } finally {
      setLoading(false)
    }
  }, [tabIndex, toast])

  useEffect(() => {
    loadInbox()
  }, [loadInbox])

  const openReview = (requestId) => {
    setSelectedRequestId(requestId)
    onOpen()
  }

  const currentList = tabIndex === 0 ? mineList : votedList

  return (
    <Container maxW="7xl" py={8}>
      <VStack spacing={6} align="stretch">
        <Box>
          <Heading size="lg" color="blue.900">
            Program Change Review
          </Heading>
          <Text fontSize="sm" color="gray.600" mt={1}>
            Review student requests requiring your approval vote.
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
                <Tab fontWeight="semibold">
                  Needs my vote {mineList.length > 0 && <Badge ml={2} colorScheme="red">{mineList.length}</Badge>}
                </Tab>
                <Tab fontWeight="semibold">I have voted</Tab>
              </TabList>

              <TabPanels>
                <TabPanel px={6} py={4}>
                  {loading ? (
                    <Flex justify="center" py={12}>
                      <Spinner size="lg" color="blue.500" />
                    </Flex>
                  ) : currentList.length === 0 ? (
                    <Flex justify="center" py={12}>
                      <Text color="gray.500" fontStyle="italic">
                        {tabIndex === 0 ? 'No requests waiting for your vote.' : 'No voted requests found.'}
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
                            <Th>Change</Th>
                            <Th>Current Step</Th>
                            <Th>Submitted</Th>
                            <Th>Action</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {currentList.map((req) => {
                            const cur = [req.currentMajor, req.currentMinor].filter(Boolean).join(' / ') || 'None'
                            const reqTarget = [req.requestedMajor, req.requestedMinor].filter(Boolean).join(' / ') || 'None'
                            return (
                              <Tr
                                key={req.id}
                                _hover={{ bg: 'blue.50', cursor: 'pointer' }}
                                onClick={() => openReview(req.id)}
                              >
                                <Td fontWeight="bold" color="blue.600">
                                  {req.requestNo}
                                </Td>
                                <Td>
                                  <Text fontWeight="semibold">{req.studentName || '—'}</Text>
                                  <Text fontSize="xs" color="gray.500">{req.studentId}</Text>
                                </Td>
                                <Td>{req.batch}</Td>
                                <Td>
                                  <Text fontSize="xs" color="gray.500">{cur}</Text>
                                  <Text fontSize="xs" fontWeight="bold" color="gray.800">
                                    → {reqTarget}
                                  </Text>
                                </Td>
                                <Td>
                                  <Badge colorScheme="blue">
                                    Step {req.stepOrder}: {req.stepName}
                                  </Badge>
                                </Td>
                                <Td fontSize="xs">
                                  {new Date(req.submittedAt).toLocaleDateString()}
                                </Td>
                                <Td>
                                  <Button
                                    size="xs"
                                    colorScheme="blue"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      openReview(req.id)
                                    }}
                                  >
                                    Review
                                  </Button>
                                </Td>
                              </Tr>
                            )
                          })}
                        </Tbody>
                      </Table>
                    </Box>
                  )}
                </TabPanel>

                <TabPanel px={6} py={4}>
                  {loading ? (
                    <Flex justify="center" py={12}>
                      <Spinner size="lg" color="blue.500" />
                    </Flex>
                  ) : currentList.length === 0 ? (
                    <Flex justify="center" py={12}>
                      <Text color="gray.500" fontStyle="italic">
                        No voted requests found.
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
                            <Th>Change</Th>
                            <Th>Status</Th>
                            <Th>Submitted</Th>
                            <Th>Action</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {currentList.map((req) => {
                            const cur = [req.currentMajor, req.currentMinor].filter(Boolean).join(' / ') || 'None'
                            const reqTarget = [req.requestedMajor, req.requestedMinor].filter(Boolean).join(' / ') || 'None'
                            return (
                              <Tr
                                key={req.id}
                                _hover={{ bg: 'blue.50', cursor: 'pointer' }}
                                onClick={() => openReview(req.id)}
                              >
                                <Td fontWeight="bold" color="blue.600">
                                  {req.requestNo}
                                </Td>
                                <Td>
                                  <Text fontWeight="semibold">{req.studentName || '—'}</Text>
                                  <Text fontSize="xs" color="gray.500">{req.studentId}</Text>
                                </Td>
                                <Td>{req.batch}</Td>
                                <Td>
                                  <Text fontSize="xs" color="gray.500">{cur}</Text>
                                  <Text fontSize="xs" fontWeight="bold" color="gray.800">
                                    → {reqTarget}
                                  </Text>
                                </Td>
                                <Td>
                                  <Badge colorScheme="green">{req.status}</Badge>
                                </Td>
                                <Td fontSize="xs">
                                  {new Date(req.submittedAt).toLocaleDateString()}
                                </Td>
                                <Td>
                                  <Button
                                    size="xs"
                                    colorScheme="blue"
                                    variant="outline"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      openReview(req.id)
                                    }}
                                  >
                                    View
                                  </Button>
                                </Td>
                              </Tr>
                            )
                          })}
                        </Tbody>
                      </Table>
                    </Box>
                  )}
                </TabPanel>
              </TabPanels>
            </Tabs>
          </CardBody>
        </Card>
      </VStack>

      {/* Right Drawer review */}
      <Drawer isOpen={isOpen} placement="right" size="xl" onClose={onClose}>
        <DrawerOverlay />
        <DrawerContent maxW="900px">
          <DrawerCloseButton />
          <DrawerHeader borderBottomWidth="1px">Request Review & Voting</DrawerHeader>
          <DrawerBody py={6}>
            {selectedRequestId && (
              <RequestReviewPanel
                requestId={selectedRequestId}
                onVoted={() => {
                  loadInbox()
                }}
              />
            )}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </Container>
  )
}
