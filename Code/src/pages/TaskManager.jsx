// src/components/TaskManager.jsx
import { useState, useEffect } from 'react';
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
  SkeletonCircle,
  SkeletonText,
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
  ClockIcon,
  UserCircleIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import { Pie } from 'react-chartjs-2';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { TableVirtuoso } from 'react-virtuoso';
import PageHeader from '../components/layout/PageHeader';
import { taskService } from '../services/taskService';
import { authService } from '../services/authService'; // Import authService to fetch user details
ChartJS.register(ArcElement, Tooltip, Legend);
const MotionCard = motion(Card);
const MotionBox = motion(Box);
const COLORS = {
  primary: '#2563eb',
  secondary: '#10b981',
  accent: '#6366f1',
  success: '#059669',
  warning: '#f97316',
  danger: '#dc2626',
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
const statusBadgeScheme = {
  assigned: 'blue',
  'in_progress': 'green',
  'pending_review': 'purple',
  completed: 'teal',
  'rejected_redo': 'orange',
};
const statusIcons = {
  assigned: ClockIcon,
  'in_progress': CheckIcon,
  'pending_review': ExclamationTriangleIcon,
  completed: CheckIcon,
  'rejected_redo': XMarkIcon,
};
function TaskListModal({ isOpen, onClose, status, tasks, user, onView, onDelete }) {
  const toast = useToast();
  return (
    <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Tasks in {status.replace('_', ' ')}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <ChakraTable variant="simple">
            <Thead>
              <Tr>
                <Th>Title</Th>
                <Th>Description</Th>
                <Th>Assignee</Th>
                <Th>Due Date</Th>
                <Th>Status</Th>
                <Th>Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {tasks.map(task => (
                <Tr key={task.id}>
                  <Td>{task.title}</Td>
                  <Td>{task.description || 'N/A'}</Td>
                  <Td>{task.assignee_name}</Td>
                  <Td>{task.end_date}</Td>
                  <Td><Badge colorScheme={statusBadgeScheme[task.status] || 'gray'}>{task.status}</Badge></Td>
                  <Td>
                    <HStack spacing={2}>
                      <IconButton
                        aria-label="View details"
                        icon={<ArrowsPointingOutIcon className="h-4 w-4" />}
                        size="sm"
                        onClick={() => onView(task.id)}
                      />
                      {user.role === 'allocator' && task.allocator_id === user.userId ? (
                        <IconButton
                          aria-label="Delete"
                          icon={<XMarkIcon className="h-4 w-4" />}
                          size="sm"
                          colorScheme="red"
                          variant="ghost"
                          onClick={() => onDelete(task.id)}
                        />
                      ) : null}
                    </HStack>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </ChakraTable>
        </ModalBody>
        <ModalFooter>
          <Button onClick={onClose}>Close</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
const TaskCard = ({ task, onStatusUpdate, onDelete, onComment, isAllocator, user, isOptimistic = false, onView }) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [localStatus, setLocalStatus] = useState(task.status);
  const [isLoading, setIsLoading] = useState(false);
  const toast = useToast();
  const availableStatuses = isAllocator ? ['completed', 'rejected_redo'] : ['in_progress', 'pending_review'];
  const handleStatusChange = async (newStatus) => {
    if (isLoading) return;
    setLocalStatus(newStatus);
    setIsLoading(true);
    try {
      await taskService.updateTaskStatus(task.id, newStatus);
      onStatusUpdate(task.id, newStatus);
      toast({
        title: 'Status updated successfully',
        description: `Task status changed to ${newStatus.replace('_', ' ')}`,
        status: 'success',
        duration: 2000,
      });
    } catch (error) {
      setLocalStatus(task.status);
      const errorMsg = error.response?.data?.message || 'Failed to update status';
      toast({
        title: 'Status update failed',
        description: errorMsg.includes('Unauthorized')
          ? 'As the task allocator, you cannot update to assignee-only statuses. Only assignees can mark as in progress or pending review.'
          : errorMsg.includes('Only allocator')
          ? 'Only the task allocator can approve or reject tasks. Please submit your work for review first.'
          : errorMsg,
        status: 'warning',
        duration: 4000,
      });
    } finally {
      setIsLoading(false);
      setPopoverOpen(false);
    }
  };
  const handleCommentSubmit = async () => {
    if (!newComment.trim()) return;
    try {
      await taskService.addComment(task.id, newComment);
      setNewComment('');
      setCommentOpen(false);
      onComment(task.id, newComment);
      toast({ title: 'Comment added successfully', status: 'success', duration: 2000 });
    } catch (error) {
      toast({ title: 'Failed to add comment', status: 'error', duration: 2000 });
    }
  };
  const isOverdue = task.end_date && new Date(task.end_date) < new Date() && localStatus !== 'completed';
  return (
    <MotionCard
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      bg={useColorModeValue(COLORS.white, 'gray.700')}
      border="1px solid"
      borderColor={useColorModeValue(COLORS.border, 'gray.600')}
      borderRadius="lg"
      shadow="md"
      whileHover={{ y: -2, scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: 0.2 }}
      mb={4}
    >
      <CardHeader p={4} pb={2}>
        <Flex justify="space-between" align="center">
          <Text fontSize="lg" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>
            {task.title}
          </Text>
          <HStack spacing={2}>
            <IconButton
              aria-label="View details"
              icon={<ArrowsPointingOutIcon className="h-4 w-4" />}
              size="sm"
              onClick={() => onView(task.id)}
              variant="ghost"
            />
            <IconButton
              aria-label="Comment"
              icon={<PencilSquareIcon className="h-4 w-4" />}
              size="sm"
              onClick={() => setCommentOpen(true)}
              variant="ghost"
            />
            {isAllocator && (
              <IconButton
                aria-label="Delete"
                icon={<XMarkIcon className="h-4 w-4" />}
                size="sm"
                colorScheme="red"
                variant="ghost"
                onClick={() => onDelete(task.id)}
              />
            )}
          </HStack>
        </Flex>
        <Flex align="center" mt={2}>
          <Icon as={statusIcons[localStatus] || DocumentTextIcon} boxSize={4} color={statusColors[localStatus]} mr={2} />
          <Badge bg={statusColors[localStatus]} color="white" px={3} py={1} borderRadius="md">
            {localStatus.replace('_', ' ').toUpperCase()}
          </Badge>
          <Popover open={popoverOpen} onClose={() => setPopoverOpen(false)} placement="bottom-end">
            <PopoverTrigger>
              <IconButton
                aria-label="Change Status"
                icon={<PencilSquareIcon className="h-4 w-4" />}
                size="sm"
                variant="ghost"
                ml={4}
                onClick={() => setPopoverOpen(!popoverOpen)}
              />
            </PopoverTrigger>
            <PopoverContent>
              <PopoverArrow />
              <PopoverBody>
                <VStack align="start">
                  {availableStatuses.map(s => (
                    <Button
                      key={s}
                      w="full"
                      justifyContent="flex-start"
                      onClick={() => handleStatusChange(s)}
                      isDisabled={isLoading}
                      colorScheme={localStatus === s ? 'blue' : 'gray'}
                    >
                      {s.replace('_', ' ')}
                    </Button>
                  ))}
                </VStack>
              </PopoverBody>
            </PopoverContent>
          </Popover>
        </Flex>
      </CardHeader>
      <CardBody p={4}>
        <Text fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')} mb={1}>
          <Icon as={ClockIcon} boxSize={3} mr={1} /> Due: {task.end_date || 'No due date'}
        </Text>
        <Text fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')} mb={2}>
          <Icon as={UserCircleIcon} boxSize={3} mr={1} /> {task.assignee_name}
        </Text>
        <Text fontSize="sm" color={useColorModeValue(COLORS.textPrimary, 'white')} mb={2}>
          {task.description || 'No description provided.'}
        </Text>
        {isOverdue && (
          <Badge colorScheme="red" mt={2}>Overdue</Badge>
        )}
      </CardBody>
      <Modal isOpen={commentOpen} onClose={() => setCommentOpen(false)}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Add Comment</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Textarea
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="Enter your comment..."
              rows={4}
            />
          </ModalBody>
          <ModalFooter>
            <Button onClick={handleCommentSubmit} isDisabled={!newComment.trim() || isLoading}>
              Submit Comment
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </MotionCard>
  );
};
const StatusColumn = ({ title, tasks, onStatusUpdate, onDelete, onComment, color, isAllocator, user, onView }) => (
  <MotionCard
    bg={useColorModeValue(COLORS.white, 'gray.700')}
    border="1px solid"
    borderColor={useColorModeValue(COLORS.border, 'gray.600')}
    borderRadius="lg"
    p={0}
    minH="400px"
    flex={1}
    whileHover={{ shadow: 'lg' }}
  >
    <CardHeader bg={color} color="white" p={4}>
      <Flex justify="space-between" align="center">
        <Text fontWeight="bold">{title}</Text>
        <Badge bg="white" color={color} px={3} py={1}>{tasks.length}</Badge>
      </Flex>
    </CardHeader>
    <CardBody p={0} overflow="hidden">
      <Box height="100%" minH="350px">
        {tasks.length === 0 ? (
          <Flex justify="center" align="center" height="100%">
            <Text color="gray.500">No tasks here yet</Text>
          </Flex>
        ) : (
          <TableVirtuoso
            data={tasks}
            style={{ height: '100%' }}
            components={{
              Table: ({ style, ...props }) => <ChakraTable style={{ ...style, tableLayout: 'fixed' }} {...props} />,
              TableHead: Thead,
              TableBody: Tbody,
              TableRow: ({ item: task, ...props }) => (
                <Tr {...props}>
                  <Td colSpan={1}>
                    <TaskCard
                      task={task}
                      onStatusUpdate={onStatusUpdate}
                      onDelete={onDelete}
                      onComment={onComment}
                      isAllocator={isAllocator}
                      user={user}
                      onView={onView}
                    />
                  </Td>
                </Tr>
              ),
            }}
          />
        )}
      </Box>
    </CardBody>
  </MotionCard>
);
const PieChartWithModal = ({ stats, tasksByStatus, onSectionClick }) => {
  const pieData = {
    labels: Object.keys(statusColors),
    datasets: [{
      data: [
        stats.assigned || 0,
        stats.in_progress || 0,
        stats.pending_review || 0,
        stats.completed || 0,
        stats.rejected_redo || 0,
      ],
      backgroundColor: Object.values(statusColors),
    }],
  };
  const pieOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'top' },
    },
    onClick: (event, elements) => {
      if (elements.length > 0) {
        const index = elements[0].index;
        const status = ['assigned', 'in_progress', 'pending_review', 'completed', 'rejected_redo'][index];
        onSectionClick(status, tasksByStatus[status] || []);
      }
    },
    animation: {
      animateRotate: true,
      duration: 2000,
    },
  };
  if (stats.total === 0) {
    return (
      <Skeleton height="250px" borderRadius="md">
        <SkeletonText mt="4" noOfLines={4} spacing="4" skeletonHeight="2" />
      </Skeleton>
    );
  }
  return (
    <Box height={{ base: '200px', md: '250px' }} position="relative">
      <Pie data={pieData} options={pieOptions} />
    </Box>
  );
};
function TaskManager() {
  const [user, setUser] = useState(null); // State for user details fetched from authService
  const toast = useToast();
  const [activeTab, setActiveTab] = useState(0);
  const [tasks, setTasks] = useState({ data: [], total: 0, stats: {}, userStats: {}, recentTasks: [], tasksByStatus: {} });
  const [assignees, setAssignees] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [assigneeSearchQuery, setAssigneeSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [createModal, setCreateModal] = useState(false);
  const [statusModal, setStatusModal] = useState({ open: false, status: '', tasks: [] });
  const [selectedTask, setSelectedTask] = useState(null);
  const [newComment, setNewComment] = useState('');
  const [formData, setFormData] = useState({ title: '', description: '', assignee_id: null, assignee_email: '', assignee_name: '', start_date: '', end_date: '' });
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  // Load user from authService on mount
  useEffect(() => {
    const currentUser = authService.getCurrentUser();
    setUser(currentUser);
  }, []);
  // Socket for real-time updates
  useEffect(() => {
    const socket = io("wss://flameprogramoffice.in:5050");
    socket.on("connect", () => {
      console.log("Connected to Socket.IO server:", socket.id);
      socket.emit("join_tasks");
    });
    socket.on("task_updated", (updatedTask) => {
      setTasks(prev => ({
        ...prev,
        data: (prev.data || []).map(t => t.id === updatedTask.id ? { ...updatedTask, assignee_name: t.assignee_name } : t)
      }));
      toast({ title: 'Task updated in real-time', status: 'info', duration: 2000 });
    });
    socket.on("task_created", (newTask) => {
      setTasks(prev => ({ ...prev, data: [...(prev.data || []), newTask], total: (prev.total || 0) + 1 }));
    });
    socket.on("task_deleted", (taskId) => {
      setTasks(prev => ({ ...prev, data: (prev.data || []).filter(t => t.id !== taskId), total: (prev.total || 0) - 1 }));
    });
    return () => socket.disconnect();
  }, [toast]);
  const fetchTasks = async (filters = {}) => {
    setLoading(true);
    try {
      const data = await taskService.getAllTasks(1, 50, filters);
      setTasks(data);
    } catch (error) {
      toast({ title: 'Failed to load tasks', description: 'Please try refreshing the page.', status: 'error' });
    } finally {
      setLoading(false);
    }
  };
  const fetchDashboard = async () => {
    setLoading(true);
    try {
      const data = await taskService.getDashboard();
      // Group tasks by status for pie chart modal
      const tasksByStatus = data.recentTasks.reduce((acc, task) => {
        acc[task.status] = acc[task.status] || [];
        acc[task.status].push(task);
        return acc;
      }, {});
      const processedData = {
        data: data.recentTasks || [],
        stats: data.globalStats || {},
        userStats: data.userStats || {},
        recentTasks: data.recentTasks || [],
        tasksByStatus,
      };
      setTasks(processedData);
    } catch (error) {
      toast({ title: 'Failed to load dashboard', description: 'Please check your connection and try again.', status: 'error' });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (!user) return; // Wait for user to be loaded
    if (activeTab === 0) {
      fetchDashboard();
    } else {
      fetchTasks(activeTab === 1 ? { search: searchQuery } : { assignee_email: user.email });
    }
  }, [activeTab, user, searchQuery]); // Depend on user
  const handlePieSectionClick = (status, tasks) => {
    setStatusModal({ open: true, status, tasks });
  };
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
      toast({ title: 'Failed to search assignees', description: 'Please try again.', status: 'error' });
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
    try {
      await taskService.createTask(formData);
      setCreateModal(false);
      setFormData({ title: '', description: '', assignee_id: null, assignee_email: '', assignee_name: '', start_date: '', end_date: '' });
      setAssigneeSearchQuery('');
      if (activeTab === 0) {
        await fetchDashboard();
      } else if (activeTab === 1) {
        await fetchTasks({ search: searchQuery });
      } else {
        await fetchTasks({ assignee_email: user.email });
      }
      toast({ title: 'Task created successfully', description: 'The assignee has been notified.', status: 'success' });
    } catch (error) {
      toast({ title: 'Failed to create task', description: 'Please check your input and try again.', status: 'error' });
    }
  };
  const handleDelete = async (id) => {
    if (!confirm('Are you sure you want to delete this task?')) return;
    try {
      await taskService.deleteTask(id);
      if (activeTab === 0) {
        await fetchDashboard();
      } else if (activeTab === 1) {
        await fetchTasks({ search: searchQuery });
      } else {
        await fetchTasks({ assignee_email: user.email });
      }
      toast({ title: 'Task deleted successfully', status: 'success' });
    } catch (error) {
      toast({ title: 'Failed to delete task', status: 'error' });
    }
  };
  const handleStatusUpdate = (id, status) => {
    setTasks(prev => {
      const oldData = prev.data || [];
      const oldTask = oldData.find(t => t.id === id);
      const updatedTask = oldTask ? { ...oldTask, status } : null;
      const oldStatus = oldTask ? oldTask.status : null;
      return {
        ...prev,
        data: oldData.map(t => t.id === id ? updatedTask : t),
        tasksByStatus: {
          ...(prev.tasksByStatus || {}),
          ...(oldStatus && oldStatus !== status ? { [oldStatus]: (prev.tasksByStatus?.[oldStatus] || []).filter(t => t.id !== id) } : {}),
          [status]: [...(prev.tasksByStatus?.[status] || []), updatedTask].filter(Boolean),
        },
      };
    });
  };
  const handleMyTaskStatusUpdate = async (taskId, newStatus, action) => {
    try {
      await taskService.updateTaskStatus(taskId, newStatus);
      handleStatusUpdate(taskId, newStatus);
      toast({
        title: `${action} successfully`,
        status: 'success',
        duration: 2000,
      });
    } catch (error) {
      toast({
        title: 'Failed to update status',
        description: error.response?.data?.message || 'Please try again.',
        status: 'error',
        duration: 4000,
      });
    }
  };
  const handleComment = (id, comment) => {
    setTasks(prev => ({
      ...prev,
      data: (prev.data || []).map(t => t.id === id ? { ...t, comments: [...(t.comments || []), { comment }] } : t)
    }));
  };
  const handleViewTask = async (id) => {
    try {
      const data = await taskService.getTaskById(id);
      setSelectedTask(data);
    } catch (error) {
      toast({ title: 'Failed to load task details', status: 'error' });
    }
  };
  // Group tasks by status for Trello-like board
  const groupedTasks = {
    assigned: (tasks.data || []).filter(t => t.status === 'assigned'),
    in_progress: (tasks.data || []).filter(t => t.status === 'in_progress'),
    pending_review: (tasks.data || []).filter(t => t.status === 'pending_review'),
    completed: (tasks.data || []).filter(t => t.status === 'completed'),
    rejected_redo: (tasks.data || []).filter(t => t.status === 'rejected_redo'),
  };
  const isAllocator = user?.role === 'allocator';
  if (!user) {
    return (
      <Box p={8} bg={useColorModeValue('gray.50', 'gray.900')} minH="100vh">
        <Skeleton height="100px" mb={6} />
        <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} spacing={6}>
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} height="150px" />
          ))}
        </SimpleGrid>
      </Box>
    );
  }
  return (
    <Box p={8} bg={useColorModeValue('gray.50', 'gray.900')} minH="100vh">
      <PageHeader
        title={`Task Management - Welcome, ${user?.username || 'User'}`}
        description="Manage tasks efficiently with real-time updates"
      />
      <Tabs index={activeTab} onChange={setActiveTab} variant="enclosed" colorScheme="blue" mb={6}>
        <TabList justifyContent="center">
          <Tab _selected={{ bg: gradientBg, color: 'white' }}>Dashboard</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white' }}>Allocations</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white' }}>My Tasks</Tab>
        </TabList>
        <TabPanels>
          <TabPanel>
            {isAllocator && (
              <Flex justify="end" mb={4}>
                <Button leftIcon={<PlusIcon />} colorScheme="blue" onClick={() => setCreateModal(true)}>
                  Create Task
                </Button>
              </Flex>
            )}
            <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} spacing={6} mb={6}>
              <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                <CardBody>
                  <HStack spacing={4}>
                    <Icon as={UserIcon} boxSize={8} color={COLORS.primary} />
                    <VStack align="start">
                      <Text fontSize="sm" color={textColor}>Total Tasks</Text>
                      <Text fontSize="2xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{tasks.stats?.total || 0}</Text>
                    </VStack>
                  </HStack>
                </CardBody>
              </MotionCard>
              <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                <CardBody>
                  <HStack spacing={4}>
                    <Icon as={ClockIcon} boxSize={8} color={COLORS.danger} />
                    <VStack align="start">
                      <Text fontSize="sm" color={textColor}>Overdue</Text>
                      <Text fontSize="2xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{tasks.stats?.overdue || 0}</Text>
                    </VStack>
                  </HStack>
                </CardBody>
              </MotionCard>
              <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                <CardBody>
                  <HStack spacing={4}>
                    <Icon as={UserCircleIcon} boxSize={8} color={COLORS.accent} />
                    <VStack align="start">
                      <Text fontSize="sm" color={textColor}>Assigned to Me</Text>
                      <Text fontSize="2xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{tasks.userStats?.totalAssigned || 0}</Text>
                    </VStack>
                  </HStack>
                </CardBody>
              </MotionCard>
            </SimpleGrid>
            <Grid templateColumns="repeat(2, 1fr)" gap={6}>
              <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                <CardHeader>Task Status Distribution</CardHeader>
                <CardBody p={4}>
                  <PieChartWithModal
                    stats={tasks.stats}
                    tasksByStatus={tasks.tasksByStatus}
                    onSectionClick={handlePieSectionClick}
                  />
                </CardBody>
              </MotionCard>
              <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                <CardHeader>Recent Tasks</CardHeader>
                <CardBody>
                  <VStack spacing={3}>
                    {tasks.recentTasks && tasks.recentTasks.length > 0 ? (
                      tasks.recentTasks.slice(0, 5).map(task => (
                        <HStack key={task.id} justify="space-between" w="full" p={3} bg="gray.50" borderRadius="md" cursor="pointer" onClick={() => handleViewTask(task.id)}>
                          <Text color={useColorModeValue(COLORS.textPrimary, 'white')} fontWeight="medium">{task.title}</Text>
                          <Badge colorScheme={statusBadgeScheme[task.status] || 'gray'} variant="subtle">{task.status}</Badge>
                        </HStack>
                      ))
                    ) : (
                      <SkeletonText noOfLines={5} spacing={3} />
                    )}
                  </VStack>
                </CardBody>
              </MotionCard>
            </Grid>
          </TabPanel>
          <TabPanel>
            <Flex justify="space-between" mb={4} align="center">
              <Text fontSize="xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>Task Allocations Board</Text>
              <HStack spacing={4}>
                <Input
                  placeholder="Search tasks..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  maxW="250px"
                />
                {isAllocator && (
                  <Button leftIcon={<PlusIcon />} colorScheme="blue" onClick={() => setCreateModal(true)}>
                    Create Task
                  </Button>
                )}
              </HStack>
            </Flex>
            {loading ? (
              <SimpleGrid columns={3} spacing={6}>
                {[...Array(5)].map((_, i) => (
                  <Skeleton key={i} height="400px" />
                ))}
              </SimpleGrid>
            ) : (
              <Grid templateColumns="repeat(3, 1fr)" gap={6}>
                <GridItem rowSpan={1}>
                  <StatusColumn
                    title="Assigned"
                    tasks={groupedTasks.assigned}
                    onStatusUpdate={handleStatusUpdate}
                    onDelete={handleDelete}
                    onComment={handleComment}
                    color={COLORS.primary}
                    isAllocator={isAllocator}
                    user={user}
                    onView={handleViewTask}
                  />
                </GridItem>
                <GridItem rowSpan={1}>
                  <StatusColumn
                    title="In Progress"
                    tasks={groupedTasks.in_progress}
                    onStatusUpdate={handleStatusUpdate}
                    onDelete={handleDelete}
                    onComment={handleComment}
                    color={COLORS.secondary}
                    isAllocator={isAllocator}
                    user={user}
                    onView={handleViewTask}
                  />
                </GridItem>
                <GridItem rowSpan={2}>
                  <StatusColumn
                    title="Completed"
                    tasks={groupedTasks.completed}
                    onStatusUpdate={handleStatusUpdate}
                    onDelete={handleDelete}
                    onComment={handleComment}
                    color={COLORS.success}
                    isAllocator={isAllocator}
                    user={user}
                    onView={handleViewTask}
                  />
                </GridItem>
                <GridItem rowStart={2}>
                  <StatusColumn
                    title="Pending Review"
                    tasks={groupedTasks.pending_review}
                    onStatusUpdate={handleStatusUpdate}
                    onDelete={handleDelete}
                    onComment={handleComment}
                    color={COLORS.accent}
                    isAllocator={isAllocator}
                    user={user}
                    onView={handleViewTask}
                  />
                </GridItem>
                <GridItem rowStart={2}>
                  <StatusColumn
                    title="Redo"
                    tasks={groupedTasks.rejected_redo}
                    onStatusUpdate={handleStatusUpdate}
                    onDelete={handleDelete}
                    onComment={handleComment}
                    color={COLORS.warning}
                    isAllocator={isAllocator}
                    user={user}
                    onView={handleViewTask}
                  />
                </GridItem>
              </Grid>
            )}
          </TabPanel>
          <TabPanel>
            <Flex justify="space-between" mb={4} align="center">
              <Text fontSize="xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>My Assigned Tasks</Text>
              {isAllocator && (
                <Button leftIcon={<PlusIcon />} colorScheme="blue" onClick={() => setCreateModal(true)}>
                  Create Task
                </Button>
              )}
            </Flex>
            {loading ? (
              <Skeleton height="400px" />
            ) : (
              <ChakraTable variant="simple" colorScheme="gray">
                <Thead>
                  <Tr>
                    <Th>Title</Th>
                    <Th>Description</Th>
                    <Th>Due Date</Th>
                    <Th>Status</Th>
                    <Th>Actions</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {(tasks.data || []).map(task => (
                    <Tr key={task.id}>
                      <Td>{task.title}</Td>
                      <Td>{task.description}</Td>
                      <Td>{task.end_date}</Td>
                      <Td><Badge colorScheme={statusBadgeScheme[task.status] || 'gray'}>{task.status}</Badge></Td>
                      <Td>
                        <HStack spacing={2}>
                          {task.status === 'assigned' && (
                            <Button
                              size="sm"
                              colorScheme="blue"
                              onClick={() => handleMyTaskStatusUpdate(task.id, 'in_progress', 'Task started')}
                            >
                              Start
                            </Button>
                          )}
                          {task.status === 'in_progress' && (
                            <Button
                              size="sm"
                              colorScheme="yellow"
                              onClick={() => handleMyTaskStatusUpdate(task.id, 'pending_review', 'Task submitted for review')}
                            >
                              Submit for Review
                            </Button>
                          )}
                          <IconButton
                            aria-label="View details"
                            icon={<ArrowsPointingOutIcon className="h-4 w-4" />}
                            size="sm"
                            onClick={() => handleViewTask(task.id)}
                          />
                        </HStack>
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </ChakraTable>
            )}
          </TabPanel>
        </TabPanels>
      </Tabs>
      <TaskListModal
        isOpen={statusModal.open}
        onClose={() => setStatusModal({ open: false, status: '', tasks: [] })}
        status={statusModal.status}
        tasks={statusModal.tasks}
        user={user}
        onView={handleViewTask}
        onDelete={handleDelete}
      />
      <Modal isOpen={!!selectedTask} onClose={() => setSelectedTask(null)} size="xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Task Details: {selectedTask?.title}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack align="start" spacing={4}>
              <FormControl>
                <FormLabel>Assignee</FormLabel>
                <Text>{selectedTask?.assignee_name}</Text>
              </FormControl>
              <FormControl>
                <FormLabel>Description</FormLabel>
                <Text>{selectedTask?.description || 'N/A'}</Text>
              </FormControl>
              <HStack w="full">
                <FormControl flex={1}>
                  <FormLabel>Start Date</FormLabel>
                  <Text>{selectedTask?.start_date}</Text>
                </FormControl>
                <FormControl flex={1}>
                  <FormLabel>End Date</FormLabel>
                  <Text>{selectedTask?.end_date}</Text>
                </FormControl>
              </HStack>
              <FormControl>
                <FormLabel>Status</FormLabel>
                <Badge colorScheme={statusBadgeScheme[selectedTask?.status]}>{selectedTask?.status?.replace('_', ' ')}</Badge>
              </FormControl>
              <FormControl>
                <FormLabel>Comments</FormLabel>
                <VStack spacing={2} w="full">
                  {selectedTask?.comments?.length > 0 ? (
                    selectedTask.comments.map((c, i) => (
                      <Box key={i} p={3} bg="gray.100" borderRadius="md" w="full">
                        <Text fontSize="sm">{c.comment}</Text>
                        <Text fontSize="xs" color="gray.500">{new Date(c.created_at).toLocaleString()} by Allocator</Text>
                      </Box>
                    ))
                  ) : (
                    <Text>No comments yet.</Text>
                  )}
                </VStack>
              </FormControl>
              {selectedTask?.allocator_id === user.userId && (
                <FormControl>
                  <FormLabel>Add Comment</FormLabel>
                  <Textarea
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                  />
                  <Button
                    mt={2}
                    onClick={async () => {
                      if (!newComment.trim()) return;
                      try {
                        await taskService.addComment(selectedTask.id, newComment);
                        const updated = await taskService.getTaskById(selectedTask.id);
                        setSelectedTask(updated);
                        setNewComment('');
                        handleComment(selectedTask.id, newComment);
                        toast({ title: 'Comment added', status: 'success' });
                      } catch (error) {
                        toast({ title: 'Failed to add comment', status: 'error' });
                      }
                    }}
                  >
                    Submit
                  </Button>
                </FormControl>
              )}
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button onClick={() => setSelectedTask(null)}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
      <Modal isOpen={createModal} onClose={() => setCreateModal(false)} size="lg">
        <ModalOverlay />
        <ModalContent bg={bgColor}>
          <ModalHeader color={useColorModeValue(COLORS.textPrimary, 'white')}>Create New Task</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={4}>
              <Input
                placeholder="Task Title"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              />
              <Textarea
                placeholder="Task Description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows={3}
              />
              <FormControl>
                <FormLabel color={useColorModeValue(COLORS.textPrimary, 'white')}>Assign To</FormLabel>
                <Popover placement="bottom" isOpen={assignees.length > 0 && assigneeSearchQuery.length >= 2} onClose={() => setAssignees([])}>
                  <PopoverTrigger>
                    <Input
                      placeholder="Search by name..."
                      value={assigneeSearchQuery}
                      onChange={(e) => handleAssigneeSearch(e.target.value)}
                    />
                  </PopoverTrigger>
                  <PopoverContent>
                    <PopoverArrow />
                    <PopoverBody maxH="200px" overflowY="auto">
                      {assignees.map(assignee => (
                        <HStack key={assignee.id} onClick={() => handleAssigneeSelect(assignee)} cursor="pointer" p={2} _hover={{ bg: 'gray.100' }}>
                          <Text fontWeight="bold">{assignee.username}</Text>
                          <Text fontSize="sm" color="gray.500">({assignee.email})</Text>
                        </HStack>
                      ))}
                    </PopoverBody>
                  </PopoverContent>
                </Popover>
                {formData.assignee_name && (
                  <Text fontSize="sm" mt={1} color="green.500">
                    Selected: {formData.assignee_name}
                  </Text>
                )}
              </FormControl>
              <HStack w="full" spacing={4}>
                <FormControl flex={1}>
                  <FormLabel color={useColorModeValue(COLORS.textPrimary, 'white')}>Start Date</FormLabel>
                  <Input
                    type="date"
                    value={formData.start_date}
                    onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
                  />
                </FormControl>
                <FormControl flex={1}>
                  <FormLabel color={useColorModeValue(COLORS.textPrimary, 'white')}>End Date</FormLabel>
                  <Input
                    type="date"
                    value={formData.end_date}
                    onChange={(e) => setFormData({ ...formData, end_date: e.target.value })}
                  />
                </FormControl>
              </HStack>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onClick={() => setCreateModal(false)}>
              Cancel
            </Button>
            <Button
              colorScheme="blue"
              onClick={handleCreateTask}
              isDisabled={!formData.title || !formData.assignee_id || !formData.start_date || !formData.end_date}
            >
              Create Task
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}
export default TaskManager;