// src/components/TaskManager.jsx
import { useState, useEffect, useRef } from 'react';
import { io } from "socket.io-client";
import { motion, AnimatePresence } from 'framer-motion';
import {
  Box,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  SimpleGrid,
  Card,
  CardBody,
  CardHeader,
  IconButton,
  Table as ChakraTable,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  Button,
  Icon,
  Text,
  VStack,
  HStack,
  Input,
  Textarea,
  Select,
  useDisclosure,
  useColorModeValue,
  useToast,
  Badge,
  Flex,
  Grid,
  GridItem,
  FormControl,
  FormLabel,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  Portal,
  Skeleton,
} from '@chakra-ui/react';
import {
  PlusIcon,
  UserIcon,
  ClipboardDocumentCheckIcon,
  MagnifyingGlassIcon,
  ArrowsPointingOutIcon,
  CheckIcon,
  XMarkIcon,
  PencilSquareIcon,
  PlayIcon,
  InformationCircleIcon,
  EyeIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from '@heroicons/react/24/outline';
import { Pie } from 'react-chartjs-2';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { TableVirtuoso } from 'react-virtuoso';
import PageHeader from '../components/layout/PageHeader'; // Assume this exists from your setup
import { taskService } from '../services/taskService';
import { authService } from '../services/authService';
ChartJS.register(ArcElement, Tooltip, Legend);
const MotionCard = motion(Card);
const MotionBox = motion(Box);
const COLORS = {
  primary: '#2563eb', // Blue for assigned
  secondary: '#f59e0b', // Amber for in progress
  accent: '#6366f1', // Purple for pending review
  success: '#059669', // Dark green for completed
  warning: '#f97316', // Orange for rejected redo
  danger: '#dc2626', // Red for overdue
  lightBg: '#f9fafb',
  textPrimary: '#111827',
  textSecondary: '#6b7280',
  white: '#ffffff',
  border: '#e5e7eb',
  gray: '#6b7280',
};
const statusColors = {
  assigned: COLORS.primary,
  'in_progress': COLORS.secondary,
  'pending_review': COLORS.accent,
  completed: COLORS.success,
  'rejected_redo': COLORS.warning,
};

// Shimmer Animation
const Shimmer = () => (
  <Box
    position="absolute"
    top={0}
    left="-150%"
    height="100%"
    width="150%"
    background="linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)"
    animation="shimmer 2s infinite"
  />
);

const SkeletonRow = ({ numCols }) => (
  <Tr>
    {[...Array(numCols)].map((_, i) => (
      <Td key={i} borderColor="gray.200">
        <Box position="relative" overflow="hidden" borderRadius="md">
          <Skeleton height="20px" />
          <Shimmer />
        </Box>
      </Td>
    ))}
  </Tr>
);

const SkeletonStatusColumn = () => (
  <MotionCard
    bg={useColorModeValue(COLORS.white, 'gray.700')}
    border="1px solid"
    borderColor={useColorModeValue(COLORS.border, 'gray.600')}
    borderRadius="lg"
    p={0}
    minH="400px"
    flexShrink={0}
    minW="280px"
    whileHover={{ shadow: 'md' }}
  >
    <CardHeader pb={2}>
      <Flex justify="space-between">
        <Skeleton height="20px" width="100px" />
        <HStack>
          <Skeleton height="20px" width="20px" borderRadius="full" />
          <Skeleton height="20px" width="20px" />
        </HStack>
      </Flex>
    </CardHeader>
    <CardBody p={4}>
      <Box height="500px" width="100%" overflowY="auto">
        <ChakraTable>
          <Thead>
            <Tr>
              <Th><Skeleton height="20px" /></Th>
            </Tr>
          </Thead>
          <Tbody>
            {[...Array(3)].map((_, i) => (
              <SkeletonRow key={i} numCols={1} />
            ))}
          </Tbody>
        </ChakraTable>
      </Box>
    </CardBody>
  </MotionCard>
);

const ActivityCard = ({ activity, onStatusUpdate, onDelete, onComment, userEmail, userId, toast, isOptimistic = false }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [localStatus, setLocalStatus] = useState(activity.status);
  const [isLoading, setIsLoading] = useState(false);
  const [showStatusPopover, setShowStatusPopover] = useState(false);

  // Determine permissions for this specific activity
  const isAllocatorForActivity = activity.allocator_id === userId;
  const canEditDelete = isAllocatorForActivity;
  const canChangeToAssigneeStatuses = !isAllocatorForActivity;
  const canChangeToAllocatorStatuses = isAllocatorForActivity;

  const availableStatuses = [];
  if (canChangeToAssigneeStatuses) {
    availableStatuses.push('in_progress', 'pending_review');
  }
  if (canChangeToAllocatorStatuses) {
    availableStatuses.push('completed', 'rejected_redo');
  }

  const handleStatusChange = async (newStatus) => {
    if (isLoading || availableStatuses.indexOf(newStatus) === -1) return;
    // Optimistic update
    const previousStatus = localStatus;
    setLocalStatus(newStatus);
    setIsLoading(true);
    try {
      await taskService.updateTaskStatus(activity.id, newStatus);
      onStatusUpdate(activity.id, newStatus);
      toast({ title: 'Status Updated', status: 'success', duration: 2000 });
    } catch (error) {
      // Revert on error
      setLocalStatus(previousStatus);
      const errorMsg = error.response?.data?.message || 'Error Updating Status';
      toast({ title: errorMsg, status: 'error', duration: 3000 });
    } finally {
      setIsLoading(false);
    }
    setShowStatusPopover(false);
  };
  const handleCommentSubmit = async () => {
    if (!newComment.trim()) return;
    try {
      await taskService.addComment(activity.id, newComment);
      setNewComment('');
      setCommentOpen(false);
      onComment(activity.id, newComment);
      toast({ title: 'Comment Added', status: 'success', duration: 2000 });
    } catch (error) {
      toast({ title: 'Error Adding Comment', status: 'error', duration: 2000 });
    }
  };
  const isOverdue = activity.end_date && new Date(activity.end_date) < new Date() && localStatus !== 'completed';
  return (
    <MotionCard
      bg={useColorModeValue(COLORS.white, 'gray.700')}
      border="1px solid"
      borderColor={useColorModeValue(COLORS.border, 'gray.600')}
      borderRadius="lg"
      shadow="sm"
      whileHover={{ y: -2, scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: 0.2 }}
      mb={4}
      animate={isOptimistic ? { y: [-10, 0, 10, 0] } : {}}
      textAlign="center"
    >
      <CardHeader pb={2}>
        <Text fontSize="lg" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{activity.title}</Text>
        <Badge mt={2} bg={statusColors[localStatus]} color="white">{localStatus.replace('_', ' ').toUpperCase()}</Badge>
        <Text mt={2} fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')}>Due: {activity.end_date}</Text>
        {activity.assignee_name && <Text fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')}>To: {activity.assignee_name}</Text>}
      </CardHeader>
      <CardBody pt={0}>
        <Text fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')} mb={2}>{activity.description}</Text>
        <Flex justify="center" gap={2}>
          {availableStatuses.length > 0 && (
            <Popover isOpen={showStatusPopover} onClose={() => setShowStatusPopover(false)}>
              <PopoverTrigger>
                <IconButton
                  aria-label="Update Status"
                  icon={<Icon as={InformationCircleIcon} />}
                  size="sm"
                  isDisabled={isLoading}
                  onClick={() => setShowStatusPopover(!showStatusPopover)}
                />
              </PopoverTrigger>
              <Portal>
                <PopoverContent>
                  <PopoverArrow />
                  <PopoverBody>
                    {availableStatuses.map(s => (
                      <Button
                        key={s}
                        variant="ghost"
                        w="full"
                        onClick={() => handleStatusChange(s)}
                        isDisabled={isLoading}
                      >
                        {s.replace('_', ' ')}
                      </Button>
                    ))}
                  </PopoverBody>
                </PopoverContent>
              </Portal>
            </Popover>
          )}
          {canEditDelete && (
            <>
              <IconButton
                aria-label="Comment"
                icon={<Icon as={PencilSquareIcon} />}
                size="sm"
                isDisabled={isLoading}
                onClick={() => setCommentOpen(true)}
              />
              <IconButton
                aria-label="Delete"
                icon={<Icon as={XMarkIcon} />}
                size="sm"
                colorScheme="red"
                variant="ghost"
                isDisabled={isLoading}
                onClick={() => onDelete(activity.id)}
              />
            </>
          )}
        </Flex>
      </CardBody>
      <Modal isOpen={commentOpen} onClose={() => setCommentOpen(false)}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Add Comment</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Textarea value={newComment} onChange={(e) => setNewComment(e.target.value)} placeholder="Enter comment..." />
          </ModalBody>
          <ModalFooter>
            <Button onClick={handleCommentSubmit} isDisabled={isLoading}>Submit</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </MotionCard>
  );
};
const StatusColumn = ({ title, activities = [], onStatusUpdate, onDelete, onComment, color, userEmail, userId, toast, showLatest = 2 }) => {
  const [expanded, setExpanded] = useState(false);
  const visibleActivities = expanded ? activities : activities.slice(0, showLatest);
  const { isOpen, onOpen, onClose } = useDisclosure();
  return (
    <MotionCard
      bg={useColorModeValue(COLORS.white, 'gray.700')}
      border="1px solid"
      borderColor={useColorModeValue(COLORS.border, 'gray.600')}
      borderRadius="lg"
      p={0}
      minH="400px"
      flexShrink={0}
      minW="280px"
      whileHover={{ shadow: 'md' }}
    >
      <CardHeader pb={2}>
        <Flex justify="space-between">
          <Text fontWeight="bold" color={color}>{title}</Text>
          <HStack>
            <Badge bg={color} color="white" rounded="full">{activities.length}</Badge>
            {activities.length > showLatest && (
              <IconButton
                aria-label="View More"
                icon={<Icon as={EyeIcon} />}
                size="xs"
                onClick={onOpen}
                variant="ghost"
              />
            )}
            {activities.length > showLatest && !expanded && (
              <IconButton
                aria-label="Expand"
                icon={<Icon as={ChevronDownIcon} />}
                size="xs"
                onClick={() => setExpanded(true)}
                variant="ghost"
              />
            )}
            {expanded && (
              <IconButton
                aria-label="Collapse"
                icon={<Icon as={ChevronUpIcon} />}
                size="xs"
                onClick={() => setExpanded(false)}
                variant="ghost"
              />
            )}
          </HStack>
        </Flex>
      </CardHeader>
      <CardBody p={4}>
        <Box height="500px" width="100%" overflowY="auto" sx={{ 
          '&::-webkit-scrollbar': { display: 'none' },
          'scrollbar-width': 'none',
          'ms-overflow-style': 'none',
          '& table': { width: '100%' } 
        }}>
          <TableVirtuoso
            data={visibleActivities}
            components={{
              Table: ({ style, ...props }) => <ChakraTable style={{ ...style, width: '100%' }} {...props} />,
              TableHead: Thead,
              TableBody: Tbody,
              TableRow: ({ item: activity, ...props }) => (
                <Tr {...props}>
                  <Td colSpan={1}>
                    <ActivityCard
                      activity={activity}
                      onStatusUpdate={onStatusUpdate}
                      onDelete={onDelete}
                      onComment={onComment}
                      userEmail={userEmail}
                      userId={userId}
                      toast={toast}
                    />
                  </Td>
                </Tr>
              ),
            }}
          />
        </Box>
      </CardBody>
      {/* Modal for View More */}
      <Modal isOpen={isOpen} onClose={onClose} size="6xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{title} Activities</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <ChakraTable variant="simple">
              <Thead>
                <Tr bg="linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)">
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Title</Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Description</Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Due Date</Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Status</Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Assignee</Th>
                  <Th color="white" borderBottom="1px solid white">Actions</Th>
                </Tr>
              </Thead>
              <Tbody>
                {(activities || []).map(activity => {
                  const isAllocatorForActivity = activity.allocator_id === userId;
                  const canChangeToAssigneeStatuses = !isAllocatorForActivity;
                  const canChangeToAllocatorStatuses = isAllocatorForActivity;
                  return (
                    <Tr key={activity.id}>
                      <Td>{activity.title}</Td>
                      <Td>{activity.description}</Td>
                      <Td>{activity.end_date}</Td>
                      <Td><Badge colorScheme={activity.status}>{activity.status}</Badge></Td>
                      <Td>{activity.assignee_name}</Td>
                      <Td>
                        {(canChangeToAssigneeStatuses || canChangeToAllocatorStatuses) && (
                          <Popover>
                            <PopoverTrigger>
                              <IconButton
                                aria-label="Actions"
                                icon={<Icon as={InformationCircleIcon} />}
                                size="sm"
                              />
                            </PopoverTrigger>
                            <Portal>
                              <PopoverContent>
                                <PopoverArrow />
                                <PopoverBody>
                                  {canChangeToAssigneeStatuses && (
                                    <>
                                      <Button
                                        key="in_progress"
                                        variant="ghost"
                                        w="full"
                                        onClick={async () => {
                                          try {
                                            await taskService.updateTaskStatus(activity.id, 'in_progress');
                                            onStatusUpdate(activity.id, 'in_progress');
                                            toast({ title: 'Status Updated', status: 'success', duration: 2000 });
                                          } catch (error) {
                                            const errorMsg = error.response?.data?.message || 'Error Updating Status';
                                            toast({ title: errorMsg, status: 'error', duration: 3000 });
                                          }
                                        }}
                                      >
                                        In Progress
                                      </Button>
                                      <Button
                                        key="pending_review"
                                        variant="ghost"
                                        w="full"
                                        onClick={async () => {
                                          try {
                                            await taskService.updateTaskStatus(activity.id, 'pending_review');
                                            onStatusUpdate(activity.id, 'pending_review');
                                            toast({ title: 'Status Updated', status: 'success', duration: 2000 });
                                          } catch (error) {
                                            const errorMsg = error.response?.data?.message || 'Error Updating Status';
                                            toast({ title: errorMsg, status: 'error', duration: 3000 });
                                          }
                                        }}
                                      >
                                        Pending Review
                                      </Button>
                                    </>
                                  )}
                                  {canChangeToAllocatorStatuses && (
                                    <>
                                      <Button
                                        key="completed"
                                        variant="ghost"
                                        w="full"
                                        onClick={async () => {
                                          try {
                                            await taskService.updateTaskStatus(activity.id, 'completed');
                                            onStatusUpdate(activity.id, 'completed');
                                            toast({ title: 'Status Updated', status: 'success', duration: 2000 });
                                          } catch (error) {
                                            const errorMsg = error.response?.data?.message || 'Error Updating Status';
                                            toast({ title: errorMsg, status: 'error', duration: 3000 });
                                          }
                                        }}
                                      >
                                        Completed
                                      </Button>
                                      <Button
                                        key="rejected_redo"
                                        variant="ghost"
                                        w="full"
                                        onClick={async () => {
                                          try {
                                            await taskService.updateTaskStatus(activity.id, 'rejected_redo');
                                            onStatusUpdate(activity.id, 'rejected_redo');
                                            toast({ title: 'Status Updated', status: 'success', duration: 2000 });
                                          } catch (error) {
                                            const errorMsg = error.response?.data?.message || 'Error Updating Status';
                                            toast({ title: errorMsg, status: 'error', duration: 3000 });
                                          }
                                        }}
                                      >
                                        Rejected/Redo
                                      </Button>
                                    </>
                                  )}
                                </PopoverBody>
                              </PopoverContent>
                            </Portal>
                          </Popover>
                        )}
                      </Td>
                    </Tr>
                  );
                })}
              </Tbody>
            </ChakraTable>
          </ModalBody>
        </ModalContent>
      </Modal>
    </MotionCard>
  );
};
function TaskManager() {
  const user = authService.getCurrentUser();
  const userEmail = user?.email;
  const userId = user?.id;
  const isAllocator = user && user.role === 'allocator';
  const toast = useToast();
  const [activeTab, setActiveTab] = useState(0);
  const [activities, setActivities] = useState({ data: [], total: 0, stats: {}, recentInProgress: [] });
  const [assignees, setAssignees] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [assigneeSearchQuery, setAssigneeSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [createModal, setCreateModal] = useState(false);
  const [formData, setFormData] = useState({ title: '', description: '', assignee_id: null, assignee_email: '', assignee_name: '', start_date: '', end_date: '' });
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const activeTabRef = useRef(activeTab);
  // Update ref when activeTab changes
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  // Socket for real-time updates
  useEffect(() => {
    const handleActivityUpdated = (updatedActivity) => {
      setActivities(prev => ({
        ...prev,
        data: (prev.data || []).map(a => a.id === updatedActivity.id ? updatedActivity : a),
        recentInProgress: (prev.recentInProgress || []).map(a => a.id === updatedActivity.id ? updatedActivity : a)
      }));
      toast({ title: 'Activity Updated in Real-Time', status: 'info', duration: 2000 });
      if (activeTabRef.current === 0) {
        fetchDashboard();
      }
    };
    const handleActivityCreated = (newActivity) => {
      setActivities(prev => ({
        ...prev,
        data: [newActivity, ...(prev.data || [])],
        total: prev.total + 1,
        recentInProgress: [newActivity, ...(prev.recentInProgress || [])].filter(a => a.status === 'in_progress').slice(0, 5)
      }));
      if (activeTabRef.current === 1) {
        // Refresh allocation board
        fetchActivities();
      }
      if (activeTabRef.current === 0) {
        fetchDashboard();
      }
    };
    const handleActivityDeleted = (activityId) => {
      setActivities(prev => ({
        ...prev,
        data: (prev.data || []).filter(a => a.id !== activityId),
        total: prev.total - 1,
        recentInProgress: (prev.recentInProgress || []).filter(a => a.id !== activityId)
      }));
      if (activeTabRef.current === 0) {
        fetchDashboard();
      }
    };

    taskService.connectSocket(handleActivityUpdated, handleActivityCreated, handleActivityDeleted);

    return () => {
      taskService.disconnectSocket();
    };
  }, [toast]);
  const fetchActivities = async (filters = {}) => {
    setLoading(true);
    try {
      const data = await taskService.getAllTasks(1, 50, filters);
      setActivities(data);
    } catch (error) {
      toast({ title: 'Error Fetching Activities', status: 'error' });
    }
    setLoading(false);
  };
  const fetchDashboard = async () => {
    setLoading(true);
    try {
      const data = await taskService.getDashboard();
      setActivities(prev => ({
        ...prev,
        stats: data.globalStats,
        userStats: data.userStats,
        recentInProgress: data.recentInProgress || []
      }));
    } catch (error) {
      toast({ title: 'Error Fetching Dashboard', status: 'error' });
    }
    setLoading(false);
  };
  useEffect(() => {
    if (activeTab === 0) {
      fetchDashboard();
    } else if (activeTab === 1) {
      fetchActivities({ search: searchQuery });
    } else {
      fetchActivities({ assignee_email: user?.email || '' });
    }
  }, [activeTab, user?.email, searchQuery]);
  const handleAssigneeSearch = async (query) => {
    setAssigneeSearchQuery(query);
    if (query.length < 2) {
      setAssignees([]);
      return;
    }
    try {
      const data = await taskService.searchAssignees(query);
      setAssignees(Array.isArray(data) ? data : []);
    } catch (error) {
      toast({ title: 'Error Searching Assignees', status: 'error' });
      setAssignees([]);
    }
  };
  const handleAssigneeSelect = (assignee) => {
    setFormData({
      ...formData,
      assignee_id: assignee.id,
      assignee_email: assignee.email,
      assignee_name: assignee.username,
    });
    setAssigneeSearchQuery(assignee.username);
    setAssignees([]);
  };
  const handleCreateTask = async (e) => {
    e.preventDefault();
    if (!formData.assignee_id) {
      toast({ title: 'Please select an assignee', status: 'warning' });
      return;
    }
    setLoading(true);
    try {
      const response = await taskService.createTask(formData);
      toast({
        title: 'Activity Created Successfully',
        description: 'Notifications are being processed in the background.',
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
      setCreateModal(false);
      setFormData({ title: '', description: '', assignee_id: null, assignee_email: '', assignee_name: '', start_date: '', end_date: '', });
      setAssigneeSearchQuery('');
      if (activeTab === 1) fetchActivities();
    } catch (error) {
      toast({ title: 'Error Creating Activity', status: 'error' });
    }
    setLoading(false);
  };
  const handleDelete = async (id) => {
    try {
      await taskService.deleteTask(id);
      fetchActivities();
    } catch (error) {
      toast({ title: 'Error Deleting Activity', status: 'error' });
    }
  };
  const handleStatusUpdate = (id, status) => {
    setActivities(prev => ({
      ...prev,
      data: (prev.data || []).map(a => a.id === id ? { ...a, status } : a),
      recentInProgress: ((prev.recentInProgress || []).map(a => a.id === id ? { ...a, status } : a)).filter(a => a.status === 'in_progress')
    }));
  };
  const handleComment = (id, comment) => {
    setActivities(prev => ({
      ...prev,
      data: (prev.data || []).map(a => a.id === id ? { ...a, comments: [...(a.comments || []), { comment }] } : a)
    }));
  };
  // Group activities by status for Trello-like board
  const groupedActivities = {
    assigned: (activities.data || []).filter(a => a.status === 'assigned'),
    in_progress: (activities.data || []).filter(a => a.status === 'in_progress'),
    pending_review: (activities.data || []).filter(a => a.status === 'pending_review'),
    completed: (activities.data || []).filter(a => a.status === 'completed'),
    rejected_redo: (activities.data || []).filter(a => a.status === 'rejected_redo'),
  };
  const pieData = {
    labels: Object.keys(statusColors),
    datasets: [{
      data: [
        activities.stats?.assigned || 0,
        activities.stats?.in_progress || 0,
        activities.stats?.pending_review || 0,
        activities.stats?.completed || 0,
        activities.stats?.rejected_redo || 0,
      ],
      backgroundColor: Object.values(statusColors),
    }],
  };
  const pieOptions = {
    responsive: true,
    plugins: { 
      legend: { 
        position: 'bottom',
        labels: {
          usePointStyle: true,
          padding: 20,
          generateLabels: (chart) => {
            const data = chart.data;
            if (data.labels.length && data.datasets.length) {
              return data.labels.map((label, i) => {
                const value = data.datasets[0].data[i];
                return {
                  text: `${label}: ${value}`,
                  fillStyle: data.datasets[0].backgroundColor[i],
                  strokeStyle: data.datasets[0].borderColor ? data.datasets[0].borderColor[i] : data.datasets[0].backgroundColor[i],
                  lineWidth: data.datasets[0].borderWidth ? data.datasets[0].borderWidth[i] : 1,
                  hidden: false,
                  index: i,
                };
              });
            }
            return [];
          }
        } 
      },
    },
  };
  const assigneeAvailableStatuses = ['assigned', 'in_progress', 'pending_review'];
  return (
    <Box p={8} bg={useColorModeValue('gray.50', 'gray.900')} minH="100vh">
      <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>
      <PageHeader
        title="Activities Management"
        description="Manage activities and events efficiently with real-time updates"
      />
      <Tabs index={activeTab} onChange={setActiveTab} variant="enclosed-colored" mb={6}>
        <TabList justifyContent="center">
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Dashboard</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Allocation Board</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>My Activities</Tab>
        </TabList>
        <TabPanels>
          {/* Dashboard Tab */}
          <TabPanel>
            {loading ? (
              <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} spacing={6} mb={6}>
                {[...Array(3)].map((_, i) => (
                  <MotionCard key={i} whileHover={{ y: -5 }} bg={bgColor}>
                    <CardBody>
                      <HStack spacing={4}>
                        <Skeleton height="32px" width="32px" borderRadius="full" />
                        <VStack align="start">
                          <Skeleton height="16px" width="100px" />
                          <Skeleton height="24px" width="60px" />
                        </VStack>
                      </HStack>
                    </CardBody>
                  </MotionCard>
                ))}
              </SimpleGrid>
            ) : (
              <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} spacing={6} mb={6}>
                <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                  <CardBody>
                    <HStack spacing={4}>
                      <Icon as={UserIcon} boxSize={8} color={COLORS.primary} />
                      <VStack align="start">
                        <Text fontSize="sm" color={textColor}>Total Activities</Text>
                        <Text fontSize="2xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{activities.stats?.total || 0}</Text>
                      </VStack>
                    </HStack>
                  </CardBody>
                </MotionCard>
                <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                  <CardBody>
                    <HStack spacing={4}>
                      <Icon as={ClipboardDocumentCheckIcon} boxSize={8} color={COLORS.secondary} />
                      <VStack align="start">
                        <Text fontSize="sm" color={textColor}>Overdue</Text>
                        <Text fontSize="2xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{activities.stats?.overdue || 0}</Text>
                      </VStack>
                    </HStack>
                  </CardBody>
                </MotionCard>
                <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                  <CardBody>
                    <HStack spacing={4}>
                      <Icon as={MagnifyingGlassIcon} boxSize={8} color={COLORS.accent} />
                      <VStack align="start">
                        <Text fontSize="sm" color={textColor}>Assigned to Me</Text>
                        <Text fontSize="2xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{activities.userStats?.totalAssigned || 0}</Text>
                      </VStack>
                    </HStack>
                  </CardBody>
                </MotionCard>
              </SimpleGrid>
            )}
            <Grid templateColumns="repeat(2, 1fr)" gap={6}>
              <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                <CardHeader>{loading ? <Skeleton height="20px" width="200px" /> : 'Activity Status Distribution'}</CardHeader>
                <CardBody>
                  <Flex justify="center" align="center" height="300px">
                    {loading ? (
                      <Skeleton height="300px" width="300px" borderRadius="full" />
                    ) : (
                      <Pie data={pieData} options={pieOptions} />
                    )}
                  </Flex>
                </CardBody>
              </MotionCard>
              <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                <CardHeader>{loading ? <Skeleton height="20px" width="200px" /> : 'In Progress Activities'}</CardHeader>
                <CardBody>
                  {loading ? (
                    <ChakraTable variant="striped" colorScheme="gray">
                      <Thead>
                        <Tr bg={gradientBg}>
                          <Th color="white">
                            <Skeleton height="20px" width="80%" />
                          </Th>
                          <Th color="white">
                            <Skeleton height="20px" width="80%" />
                          </Th>
                          <Th color="white">
                            <Skeleton height="20px" width="80%" />
                          </Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {[...Array(5)].map((_, i) => (
                          <SkeletonRow key={i} numCols={3} />
                        ))}
                      </Tbody>
                    </ChakraTable>
                  ) : (
                    <ChakraTable variant="striped" colorScheme="gray">
                      <Thead>
                        <Tr bg="linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)">
                          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Title</Th>
                          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Due Date</Th>
                          <Th color="white" borderBottom="1px solid white">Assignee</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {(activities.recentInProgress || []).map(activity => (
                          <Tr key={activity.id}>
                            <Td color={useColorModeValue(COLORS.textPrimary, 'white')}>{activity.title}</Td>
                            <Td>{activity.end_date}</Td>
                            <Td>{activity.assignee_name}</Td>
                          </Tr>
                        ))}
                        {(!activities.recentInProgress || activities.recentInProgress.length === 0) && (
                          <Tr>
                            <Td colSpan={3} textAlign="center" color={textColor}>No in-progress activities</Td>
                          </Tr>
                        )}
                      </Tbody>
                    </ChakraTable>
                  )}
                </CardBody>
              </MotionCard>
            </Grid>
          </TabPanel>
          {/* Allocation Board Tab */}
          <TabPanel>
            <Flex justify="space-between" mb={4}>
              <Text fontSize="xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>Activity Allocations Board</Text>
              <HStack spacing={4}>
                <Input
                  placeholder="Search activities..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  maxW="250px"
                />
                <Button leftIcon={<PlusIcon />} colorScheme="blue" onClick={() => setCreateModal(true)}>
                  Create Activity
                </Button>
              </HStack>
            </Flex>
            {loading ? (
              <Flex overflowX="auto" gap={4} pb={4}>
                {[...Array(5)].map((_, i) => (
                  <SkeletonStatusColumn key={i} />
                ))}
              </Flex>
            ) : (
              <Flex overflowX="auto" gap={4} pb={4}>
                <StatusColumn
                  title="Assigned"
                  activities={groupedActivities.assigned}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.primary}
                  userEmail={userEmail}
                  userId={userId}
                  toast={toast}
                />
                <StatusColumn
                  title="In Progress"
                  activities={groupedActivities.in_progress}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.secondary}
                  userEmail={userEmail}
                  userId={userId}
                  toast={toast}
                />
                <StatusColumn
                  title="Pending Review"
                  activities={groupedActivities.pending_review}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.accent}
                  userEmail={userEmail}
                  userId={userId}
                  toast={toast}
                />
                <StatusColumn
                  title="Completed"
                  activities={groupedActivities.completed}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.success}
                  userEmail={userEmail}
                  userId={userId}
                  toast={toast}
                />
                <StatusColumn
                  title="Redo"
                  activities={groupedActivities.rejected_redo}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.warning}
                  userEmail={userEmail}
                  userId={userId}
                  toast={toast}
                />
              </Flex>
            )}
          </TabPanel>
          {/* My Activities Tab */}
          <TabPanel>
            <Text fontSize="xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')} mb={4}>My Assigned Activities</Text>
            {loading ? (
              <ChakraTable variant="simple" colorScheme="gray">
                <Thead>
                  <Tr bg={gradientBg}>
                    <Th color="white">
                      <Skeleton height="20px" width="80%" />
                    </Th>
                    <Th color="white">
                      <Skeleton height="20px" width="80%" />
                    </Th>
                    <Th color="white">
                      <Skeleton height="20px" width="80%" />
                    </Th>
                    <Th color="white">
                      <Skeleton height="20px" width="80%" />
                    </Th>
                    <Th color="white">
                      <Skeleton height="20px" width="80%" />
                    </Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {[...Array(5)].map((_, i) => (
                    <SkeletonRow key={i} numCols={5} />
                  ))}
                </Tbody>
              </ChakraTable>
            ) : (
              <ChakraTable variant="simple" colorScheme="gray">
                <Thead>
                  <Tr bg="linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)">
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Title</Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Description</Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Due Date</Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Status</Th>
                    <Th color="white" borderBottom="1px solid white">Actions</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {(activities.data || []).map(activity => {
                    const isAllocatorForActivity = activity.allocator_id === userId;
                    const availableStatusesForActivity = [];
                    if (!isAllocatorForActivity) {
                      availableStatusesForActivity.push('in_progress', 'pending_review');
                    }
                    if (isAllocatorForActivity) {
                      availableStatusesForActivity.push('completed', 'rejected_redo');
                    }
                    return (
                      <Tr key={activity.id}>
                        <Td>{activity.title}</Td>
                        <Td>{activity.description}</Td>
                        <Td>{activity.end_date}</Td>
                        <Td><Badge colorScheme={activity.status}>{activity.status}</Badge></Td>
                        <Td>
                          {availableStatusesForActivity.length > 0 && (
                            <Popover>
                              <PopoverTrigger>
                                <IconButton
                                  aria-label="Update Status"
                                  icon={<Icon as={InformationCircleIcon} />}
                                  size="sm"
                                />
                              </PopoverTrigger>
                              <Portal>
                                <PopoverContent>
                                  <PopoverArrow />
                                  <PopoverBody>
                                    {availableStatusesForActivity.map(s => (
                                      <Button
                                        key={s}
                                        variant="ghost"
                                        w="full"
                                        onClick={async () => {
                                          try {
                                            await taskService.updateTaskStatus(activity.id, s);
                                            handleStatusUpdate(activity.id, s);
                                            toast({ title: 'Status Updated', status: 'success', duration: 2000 });
                                          } catch (error) {
                                            const errorMsg = error.response?.data?.message || 'Error Updating Status';
                                            toast({ title: errorMsg, status: 'error', duration: 3000 });
                                          }
                                        }}
                                      >
                                        {s.replace('_', ' ')}
                                      </Button>
                                    ))}
                                  </PopoverBody>
                                </PopoverContent>
                              </Portal>
                            </Popover>
                          )}
                        </Td>
                      </Tr>
                    );
                  })}
                </Tbody>
              </ChakraTable>
            )}
          </TabPanel>
        </TabPanels>
      </Tabs>
      {/* Create Activity Modal */}
      <Modal isOpen={createModal} onClose={() => setCreateModal(false)} size="lg">
        <ModalOverlay />
        <ModalContent bg={bgColor}>
          <ModalHeader color={useColorModeValue(COLORS.textPrimary, 'white')}>Create New Activity</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={4}>
              <Input placeholder="Title" value={formData.title} onChange={(e) => setFormData({...formData, title: e.target.value})} />
              <Textarea placeholder="Description" value={formData.description} onChange={(e) => setFormData({...formData, description: e.target.value})} />
              <FormControl>
                <FormLabel color={useColorModeValue(COLORS.textPrimary, 'white')}>Assignee</FormLabel>
                <Popover placement="bottom-start" isOpen={assignees.length > 0} onClose={() => setAssignees([])}>
                  <PopoverTrigger>
                    <Input
                      placeholder="Search Assignee by Name"
                      value={assigneeSearchQuery}
                      onChange={(e) => handleAssigneeSearch(e.target.value)}
                    />
                  </PopoverTrigger>
                  <Portal>
                    <PopoverContent bg={bgColor} borderColor={borderColor}>
                      <PopoverArrow />
                      <PopoverBody maxH="200px" overflowY="auto">
                        {assignees.map((assignee) => (
                          <Button
                            key={assignee.id}
                            variant="ghost"
                            w="full"
                            justifyContent="flex-start"
                            onClick={() => handleAssigneeSelect(assignee)}
                            size="sm"
                            color={useColorModeValue(COLORS.textPrimary, 'white')}
                          >
                            <Text fontWeight="bold" mr={2}>{assignee.username}</Text>
                            <Text fontSize="sm" color={textColor}>({assignee.email})</Text>
                          </Button>
                        ))}
                      </PopoverBody>
                    </PopoverContent>
                  </Portal>
                </Popover>
                {formData.assignee_name && (
                  <Text fontSize="sm" mt={1} color={useColorModeValue(COLORS.primary, 'blue.300')}>
                    Selected: {formData.assignee_name} ({formData.assignee_email})
                  </Text>
                )}
              </FormControl>
              <HStack w="full" spacing={4}>
                <FormControl flex={1}>
                  <FormLabel color={useColorModeValue(COLORS.textPrimary, 'white')}>Start Date</FormLabel>
                  <Input type="date" value={formData.start_date} onChange={(e) => setFormData({...formData, start_date: e.target.value})} />
                </FormControl>
                <FormControl flex={1}>
                  <FormLabel color={useColorModeValue(COLORS.textPrimary, 'white')}>End Date</FormLabel>
                  <Input type="date" value={formData.end_date} onChange={(e) => setFormData({...formData, end_date: e.target.value})} />
                </FormControl>
              </HStack>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={() => setCreateModal(false)}>
              Cancel
            </Button>
            <Button colorScheme="blue" onClick={handleCreateTask} isDisabled={!formData.assignee_id || loading}>
              {loading ? 'Creating...' : 'Create'}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}
export default TaskManager;