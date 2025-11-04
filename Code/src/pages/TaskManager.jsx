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
} from '@heroicons/react/24/outline';
import { Pie } from 'react-chartjs-2';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { TableVirtuoso } from 'react-virtuoso';
import PageHeader from '../components/layout/PageHeader'; // Assume this exists from your setup
import { taskService } from '../services/taskService';

ChartJS.register(ArcElement, Tooltip, Legend);

const MotionCard = motion(Card);
const MotionBox = motion(Box);

const COLORS = {
  primary: '#2563eb', // Blue for assigned
  secondary: '#10b981', // Green for in progress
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

const TaskCard = ({ task, onStatusUpdate, onDelete, onComment, isAllocator, isOptimistic = false }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [localStatus, setLocalStatus] = useState(task.status);
  const [isLoading, setIsLoading] = useState(false);
  const toast = useToast();

  const handleStatusChange = async (newStatus) => {
    if (isLoading) return; // Prevent multiple clicks

    // Optimistic update
    const previousStatus = localStatus;
    setLocalStatus(newStatus);
    setIsLoading(true);

    try {
      await taskService.updateTaskStatus(task.id, newStatus);
      onStatusUpdate(task.id, newStatus);
      toast({ title: 'Status Updated', status: 'success', duration: 2000 });
    } catch (error) {
      // Revert on error
      setLocalStatus(previousStatus);
      toast({ title: 'Error Updating Status', status: 'error', duration: 2000 });
    } finally {
      setIsLoading(false);
    }
  };

  const handleCommentSubmit = async () => {
    if (!newComment.trim()) return;
    try {
      await taskService.addComment(task.id, newComment);
      setNewComment('');
      setCommentOpen(false);
      onComment(task.id, newComment);
      toast({ title: 'Comment Added', status: 'success', duration: 2000 });
    } catch (error) {
      toast({ title: 'Error Adding Comment', status: 'error', duration: 2000 });
    }
  };

  const isOverdue = task.end_date && new Date(task.end_date) < new Date() && localStatus !== 'completed';

  const isAllocatorView = isAllocator; // Assume passed from parent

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
    >
      <CardHeader pb={2}>
        <Flex justify="space-between" align="center">
          <Text fontSize="lg" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{task.title}</Text>
          <Badge colorScheme={isOverdue ? 'red' : 'gray'}>{isOverdue ? 'Overdue' : ''}</Badge>
        </Flex>
        <HStack spacing={2} mt={1}>
          <Badge bg={statusColors[localStatus]} color="white">{localStatus.replace('_', ' ').toUpperCase()}</Badge>
          <Text fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')}>Due: {task.end_date}</Text>
          {task.assignee_name && <Text fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')}>To: {task.assignee_name}</Text>}
        </HStack>
      </CardHeader>
      <CardBody pt={0}>
        <Text fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')} mb={2}>{task.description}</Text>
        <HStack spacing={2} wrap="wrap">
          {['in_progress', 'pending_review'].map(s => (
            <Button
              key={s}
              size="xs"
              colorScheme={localStatus === s ? 'blue' : 'gray'}
              isDisabled={isLoading}
              onClick={() => handleStatusChange(s)}
              leftIcon={<Icon as={CheckIcon} boxSize={3} />}
            >
              {s.replace('_', ' ')}
            </Button>
          ))}
          {isAllocatorView && ['completed', 'rejected_redo'].map(s => (
            <Button
              key={s}
              size="xs"
              colorScheme={localStatus === s ? 'blue' : 'gray'}
              isDisabled={isLoading}
              onClick={() => handleStatusChange(s)}
              leftIcon={<Icon as={CheckIcon} boxSize={3} />}
            >
              {s.replace('_', ' ')}
            </Button>
          ))}
          <IconButton
            aria-label="Comment"
            icon={<Icon as={PencilSquareIcon} />}
            size="xs"
            isDisabled={isLoading}
            onClick={() => setCommentOpen(true)}
          />
          <IconButton
            aria-label="Delete"
            icon={<Icon as={XMarkIcon} />}
            size="xs"
            colorScheme="red"
            variant="ghost"
            isDisabled={isLoading}
            onClick={() => onDelete(task.id)}
          />
        </HStack>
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

const StatusColumn = ({ title, tasks, onStatusUpdate, onDelete, onComment, color, isAllocator }) => (
  <MotionCard
    bg={useColorModeValue(COLORS.white, 'gray.700')}
    border="1px solid"
    borderColor={useColorModeValue(COLORS.border, 'gray.600')}
    borderRadius="lg"
    p={0}
    minH="400px"
    flex={1}
    whileHover={{ shadow: 'md' }}
  >
    <CardHeader pb={2}>
      <Flex justify="space-between">
        <Text fontWeight="bold" color={color}>{title}</Text>
        <Badge bg={color} color="white" rounded="full">{tasks.length}</Badge>
      </Flex>
    </CardHeader>
    <CardBody p={4}>
      <Box height="500px">
        <TableVirtuoso
          data={tasks}
          components={{
            Table: ({ style, ...props }) => <ChakraTable style={{ ...style }} {...props} />,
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
                  />
                </Td>
              </Tr>
            ),
          }}
        />
      </Box>
    </CardBody>
  </MotionCard>
);

function TaskManager() {
  const user = JSON.parse(localStorage.getItem('user'));
  const toast = useToast();
  const [activeTab, setActiveTab] = useState(0);
  const [tasks, setTasks] = useState({ data: [], total: 0, stats: {}, recentTasks: [] });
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

  // Socket for real-time updates
  useEffect(() => {
    const socket = io("wss://flameprogramoffice.in:5050");
    socket.on("connect", () => {
      console.log("Connected to Socket.IO server:", socket.id);
      socket.emit("join_tasks"); // Assume backend rooms
    });
    socket.on("task_updated", (updatedTask) => {
      // Enrich updated task with name if needed
      if (updatedTask.assignee_id) {
        // Assume we fetch name here or from cache, but for simplicity, use existing
        setTasks(prev => ({
          ...prev,
          data: prev.data.map(t => t.id === updatedTask.id ? { ...updatedTask, assignee_name: t.assignee_name } : t)
        }));
      } else {
        setTasks(prev => ({
          ...prev,
          data: prev.data.map(t => t.id === updatedTask.id ? updatedTask : t)
        }));
      }
      toast({ title: 'Task Updated in Real-Time', status: 'info', duration: 2000 });
    });
    socket.on("task_created", (newTask) => {
      setTasks(prev => ({ ...prev, data: [newTask, ...prev.data], total: prev.total + 1 }));
    });
    socket.on("task_deleted", (taskId) => {
      setTasks(prev => ({ ...prev, data: prev.data.filter(t => t.id !== taskId), total: prev.total - 1 }));
    });
    return () => socket.disconnect();
  }, [toast]);

  const fetchTasks = async (filters = {}) => {
    setLoading(true);
    try {
      const data = await taskService.getAllTasks(1, 50, filters);
      setTasks(data);
    } catch (error) {
      toast({ title: 'Error Fetching Tasks', status: 'error' });
    }
    setLoading(false);
  };

  const fetchDashboard = async () => {
    setLoading(true);
    try {
      const data = await taskService.getDashboard();
      setTasks(prev => ({ ...prev, stats: data.globalStats, userStats: data.userStats, recentTasks: data.recentTasks }));
    } catch (error) {
      toast({ title: 'Error Fetching Dashboard', status: 'error' });
    }
    setLoading(false);
  };

  useEffect(() => {
    if (activeTab === 0) {
      fetchDashboard();
    } else {
      fetchTasks(activeTab === 1 ? { search: searchQuery } : { assignee_email: user.email });
    }
  }, [activeTab, user.email, searchQuery]);

  const handleAssigneeSearch = async (query) => {
    setAssigneeSearchQuery(query);
    if (query.length < 2) {
      setAssignees([]);
      return;
    }
    try {
      const response = await fetch(`https://flameprogramoffice.in:5050/api/tasks/search-assignees?query=${encodeURIComponent(query)}`, {
        credentials: 'include',
      });
      const data = await response.json();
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
    try {
      await taskService.createTask(formData);
      setCreateModal(false);
      setFormData({ title: '', description: '', assignee_id: null, assignee_email: '', assignee_name: '', start_date: '', end_date: '', });
      setAssigneeSearchQuery('');
      if (activeTab === 1) fetchTasks();
      toast({ title: 'Task Created', status: 'success' });
    } catch (error) {
      toast({ title: 'Error Creating Task', status: 'error' });
    }
  };

  const handleDelete = async (id) => {
    try {
      await taskService.deleteTask(id);
      fetchTasks();
    } catch (error) {
      toast({ title: 'Error Deleting Task', status: 'error' });
    }
  };

  const handleStatusUpdate = (id, status) => {
    setTasks(prev => ({
      ...prev,
      data: prev.data.map(t => t.id === id ? { ...t, status } : t)
    }));
  };

  const handleComment = (id, comment) => {
    setTasks(prev => ({
      ...prev,
      data: prev.data.map(t => t.id === id ? { ...t, comments: [...(t.comments || []), { comment }] } : t)
    }));
  };

  // Group tasks by status for Trello-like board
  const groupedTasks = {
    assigned: tasks.data.filter(t => t.status === 'assigned'),
    in_progress: tasks.data.filter(t => t.status === 'in_progress'),
    pending_review: tasks.data.filter(t => t.status === 'pending_review'),
    completed: tasks.data.filter(t => t.status === 'completed'),
    rejected_redo: tasks.data.filter(t => t.status === 'rejected_redo'),
  };

  const pieData = {
    labels: Object.keys(statusColors),
    datasets: [{
      data: [
        tasks.stats?.assigned || 0,
        tasks.stats?.in_progress || 0,
        tasks.stats?.pending_review || 0,
        tasks.stats?.completed || 0,
        tasks.stats?.rejected_redo || 0,
      ],
      backgroundColor: Object.values(statusColors),
    }],
  };

  const pieOptions = {
    responsive: true,
    plugins: { legend: { position: 'top' } },
  };

  const isAllocator = true; // Assume for demo; in real, check role

  return (
    <Box p={8} bg={useColorModeValue('gray.50', 'gray.900')} minH="100vh">
      <PageHeader
        title={`Task Management - Welcome, ${user?.username || 'User'}`}
        description="Manage tasks efficiently with real-time updates"
      />
      <Tabs index={activeTab} onChange={setActiveTab} variant="enclosed-colored" mb={6}>
        <TabList justifyContent="center">
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Dashboard</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Allocation</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>My Tasks</Tab>
        </TabList>
        <TabPanels>
          {/* Dashboard Tab */}
          <TabPanel>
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
                    <Icon as={ClipboardDocumentCheckIcon} boxSize={8} color={COLORS.secondary} />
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
                    <Icon as={MagnifyingGlassIcon} boxSize={8} color={COLORS.accent} />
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
                <CardBody>
                  <Box height="300px">
                    <Pie data={pieData} options={pieOptions} />
                  </Box>
                </CardBody>
              </MotionCard>
              <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
                <CardHeader>Recent Tasks</CardHeader>
                <CardBody>
                  <VStack spacing={2}>
                    {tasks.recentTasks?.slice(0, 5).map(task => (
                      <HStack key={task.id} justify="space-between">
                        <Text color={useColorModeValue(COLORS.textPrimary, 'white')}>{task.title}</Text>
                        <Badge colorScheme={task.status}>{task.status}</Badge>
                      </HStack>
                    )) || <Text color={textColor}>No recent tasks</Text>}
                  </VStack>
                </CardBody>
              </MotionCard>
            </Grid>
          </TabPanel>

          {/* Allocations Tab - Trello-like Board */}
          <TabPanel>
            <Flex justify="space-between" mb={4}>
              <Text fontSize="xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>Task Allocations Board</Text>
              <HStack spacing={4}>
                <Input
                  placeholder="Search tasks..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  maxW="250px"
                />
                <Button leftIcon={<PlusIcon />} colorScheme="blue" onClick={() => setCreateModal(true)}>
                  Create Task
                </Button>
              </HStack>
            </Flex>
            {loading ? <Text color={textColor}>Loading...</Text> : (
              <Grid templateColumns="repeat(auto-fit, minmax(250px, 1fr))" gap={4}>
                <StatusColumn
                  title="Assigned"
                  tasks={groupedTasks.assigned}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.primary}
                  isAllocator={isAllocator}
                />
                <StatusColumn
                  title="In Progress"
                  tasks={groupedTasks.in_progress}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.secondary}
                  isAllocator={isAllocator}
                />
                <StatusColumn
                  title="Pending Review"
                  tasks={groupedTasks.pending_review}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.accent}
                  isAllocator={isAllocator}
                />
                <StatusColumn
                  title="Completed"
                  tasks={groupedTasks.completed}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.success}
                  isAllocator={isAllocator}
                />
                <StatusColumn
                  title="Redo"
                  tasks={groupedTasks.rejected_redo}
                  onStatusUpdate={handleStatusUpdate}
                  onDelete={handleDelete}
                  onComment={handleComment}
                  color={COLORS.warning}
                  isAllocator={isAllocator}
                />
              </Grid>
            )}
          </TabPanel>

          {/* My Tasks Tab */}
          <TabPanel>
            <Text fontSize="xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')} mb={4}>My Assigned Tasks</Text>
            {loading ? <Text color={textColor}>Loading...</Text> : (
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
                  {tasks.data.map(task => (
                    <Tr key={task.id}>
                      <Td>{task.title}</Td>
                      <Td>{task.description}</Td>
                      <Td>{task.end_date}</Td>
                      <Td><Badge colorScheme="blue">{task.status}</Badge></Td>
                      <Td>
                        <Button size="sm" onClick={() => handleStatusUpdate(task.id, 'in_progress')}>Start</Button>
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </ChakraTable>
            )}
          </TabPanel>
        </TabPanels>
      </Tabs>

      {/* Create Task Modal */}
      <Modal isOpen={createModal} onClose={() => setCreateModal(false)} size="lg">
        <ModalOverlay />
        <ModalContent bg={bgColor}>
          <ModalHeader color={useColorModeValue(COLORS.textPrimary, 'white')}>Create New Task</ModalHeader>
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
            <Button colorScheme="blue" onClick={handleCreateTask} isDisabled={!formData.assignee_id}>
              Create
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default TaskManager;