// src/components/TaskManager.jsx
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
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
  Select as ChakraSelect,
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
  Tag,
  TagLabel,
  Switch,
  FormHelperText,
  Divider,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Stack,
  Center,
  Tooltip,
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
  ClockIcon,
  CalendarIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { Pie } from 'react-chartjs-2';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { DndContext, closestCenter, useSensor, useSensors, PointerSensor } from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import AsyncSelect from 'react-select/async';
import { RRule, rrulestr } from 'rrule'; // Use rrule directly to avoid DOM errors
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import PageHeader from '../components/layout/PageHeader';
import { taskService } from '../services/taskService';
import { authService } from '../services/authService';

ChartJS.register(ArcElement, Tooltip, Legend);

const MotionCard = motion(Card);
const MotionBox = motion(Box);

const COLORS = {
  primary: '#2563eb',
  secondary: '#f59e0b',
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
  gradient: 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)',
};

const statusColors = {
  assigned: COLORS.primary,
  in_progress: COLORS.secondary,
  pending_review: COLORS.accent,
  completed: COLORS.success,
  rejected_redo: COLORS.warning,
};

const statusOrder = ['assigned', 'in_progress', 'pending_review', 'completed', 'rejected_redo'];

// Drag Handle
function DragHandle() {
  return <Icon as={ArrowsPointingOutIcon} boxSize={4} cursor="grab" color="gray.400" />;
}

const SortableItem = ({ id, children }) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  return (
    <Box ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <HStack>{children}</HStack>
    </Box>
  );
};

// Activity Card
const ActivityCard = ({ activity, onStatusUpdate, onDelete, onComment, userEmail, userId, toast, isDragging = false }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [localStatus, setLocalStatus] = useState(activity.status);
  const [isLoading, setIsLoading] = useState(false);
  const [showStatusPopover, setShowStatusPopover] = useState(false);

  const isAllocatorForActivity = activity.allocator_id === userId;
  const canChangeToAssigneeStatuses = !isAllocatorForActivity;
  const canChangeToAllocatorStatuses = isAllocatorForActivity;

  const availableStatuses = [];
  if (canChangeToAssigneeStatuses) availableStatuses.push('in_progress', 'pending_review');
  if (canChangeToAllocatorStatuses) availableStatuses.push('completed', 'rejected_redo');

  const handleStatusChange = async (newStatus) => {
    if (isLoading || !availableStatuses.includes(newStatus)) return;
    const previousStatus = localStatus;
    setLocalStatus(newStatus);
    setIsLoading(true);
    try {
      await taskService.updateTaskStatus(activity.id, newStatus);
      onStatusUpdate(activity.id, newStatus);
      toast({ title: 'Status Updated', status: 'success', duration: 2000 });
    } catch (error) {
      setLocalStatus(previousStatus);
      toast({ title: error.response?.data?.message || 'Error Updating Status', status: 'error', duration: 3000 });
    } finally {
      setIsLoading(false);
      setShowStatusPopover(false);
    }
  };

  const isOverdue = activity.end_date && new Date(`${activity.end_date}T${activity.end_time || '23:59'}:00`) < new Date() && localStatus !== 'completed';

  return (
    <MotionCard
      bg={useColorModeValue(COLORS.white, 'gray.700')}
      border="1px solid"
      borderColor={useColorModeValue(COLORS.border, 'gray.600')}
      borderRadius="lg"
      shadow={isDragging ? 'lg' : 'sm'}
      whileHover={{ y: -2, scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      mb={4}
      opacity={isDragging ? 0.8 : 1}
      position="relative"
    >
      {isDragging && <Box position="absolute" inset={0} bg="blue.500" opacity={0.2} borderRadius="lg" />}
      <CardHeader pb={2}>
        <Text fontSize="lg" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>
          {activity.title}
        </Text>
        <HStack mt={1} spacing={2}>
          <Badge bg={statusColors[localStatus]} color="white">
            {localStatus.replace('_', ' ').toUpperCase()}
          </Badge>
          {isOverdue && <Badge bg={COLORS.danger} color="white">Overdue</Badge>}
        </HStack>
        <Text mt={2} fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')}>
          <Icon as={CalendarIcon} boxSize={3} mr={1} />
          Due: {activity.end_date} {activity.end_time && `at ${activity.end_time}`}
        </Text>
        {activity.assignees?.length > 0 && (
          <HStack mt={1} wrap="wrap" spacing={1}>
            {activity.assignees.map((a, i) => (
              <Tag key={i} size="sm" bg={COLORS.primary} color="white">
                <TagLabel>{a.username}</TagLabel>
              </Tag>
            ))}
          </HStack>
        )}
      </CardHeader>
      <CardBody pt={0}>
        <Text fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')} mb={3}>
          {activity.description}
        </Text>
        <Flex justify="center" gap={2}>
          {availableStatuses.length > 0 && (
            <Popover isOpen={showStatusPopover} onClose={() => setShowStatusPopover(false)}>
              <PopoverTrigger>
                <IconButton
                  size="sm"
                  icon={<Icon as={PlayIcon} />}
                  isDisabled={isLoading}
                  onClick={() => setShowStatusPopover(true)}
                />
              </PopoverTrigger>
              <Portal>
                <PopoverContent>
                  <PopoverArrow />
                  <PopoverBody>
                    {availableStatuses.map((s) => (
                      <Button key={s} variant="ghost" w="full" onClick={() => handleStatusChange(s)} isDisabled={isLoading}>
                        {s.replace('_', ' ')}
                      </Button>
                    ))}
                  </PopoverBody>
                </PopoverContent>
              </Portal>
            </Popover>
          )}
          {isAllocatorForActivity && (
            <>
              <IconButton size="sm" icon={<Icon as={PencilSquareIcon} />} onClick={() => setCommentOpen(true)} />
              <IconButton size="sm" icon={<Icon as={XMarkIcon} />} colorScheme="red" variant="ghost" onClick={() => onDelete(activity.id)} />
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
            <ReactQuill theme="snow" value={newComment} onChange={setNewComment} placeholder="Enter comment..." />
          </ModalBody>
          <ModalFooter>
            <Button onClick={async () => {
              if (!newComment.trim()) return;
              try {
                await taskService.addComment(activity.id, newComment);
                onComment(activity.id, newComment);
                setNewComment('');
                setCommentOpen(false);
                toast({ title: 'Comment Added', status: 'success' });
              } catch {
                toast({ title: 'Error', status: 'error' });
              }
            }}>
              Submit
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </MotionCard>
  );
};

// Status Column
const StatusColumn = ({ id, title, activities = [], items, onStatusUpdate, onDelete, onComment, color, userId, toast }) => {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { setNodeRef } = useDroppable({ id });

  const orderedActivities = useMemo(() => {
    return items.map(id => activities.find(a => a.id === id)).filter(Boolean);
  }, [items, activities]);

  return (
    <SortableContext items={items} strategy={verticalListSortingStrategy}>
      <MotionCard
        bg={useColorModeValue(COLORS.white, 'gray.700')}
        border="1px solid"
        borderColor={useColorModeValue(COLORS.border, 'gray.600')}
        borderRadius="lg"
        p={0}
        minH="400px"
        minW="280px"
        flexShrink={0}
        whileHover={{ shadow: 'md' }}
      >
        <CardHeader pb={2}>
          <Flex justify="space-between" align="center">
            <Text fontWeight="bold" color={color}>{title}</Text>
            <HStack>
              <Badge bg={color} color="white" rounded="full">{activities.length}</Badge>
              {activities.length > 3 && (
                <IconButton size="xs" icon={<Icon as={EyeIcon} />} onClick={onOpen} variant="ghost" />
              )}
            </HStack>
          </Flex>
        </CardHeader>
        <CardBody p={4}>
          <Box ref={setNodeRef} height="500px" overflowY="auto" sx={{ '&::-webkit-scrollbar': { display: 'none' } }}>
            <VStack spacing={4} align="stretch">
              {orderedActivities.map((activity) => (
                <SortableItem key={activity.id} id={activity.id}>
                  <DragHandle />
                  <ActivityCard
                    activity={activity}
                    onStatusUpdate={onStatusUpdate}
                    onDelete={onDelete}
                    onComment={onComment}
                    userId={userId}
                    toast={toast}
                  />
                </SortableItem>
              ))}
            </VStack>
          </Box>
        </CardBody>
      </MotionCard>
    </SortableContext>
  );
};

// Time Input with Popover (AM/PM)
const TimeInputWithPopover = ({ value, onChange, label }) => {
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [period, setPeriod] = useState('AM');

  useEffect(() => {
    if (value) {
      const [h, m] = value.split(':');
      let hour = parseInt(h);
      const isPM = hour >= 12;
      setPeriod(isPM ? 'PM' : 'AM');
      setHours(hour % 12 || 12);
      setMinutes(m);
    }
  }, [value]);

  const updateTime = () => {
    let h = parseInt(hours) || 0;
    if (period === 'PM' && h !== 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    onChange(`${h.toString().padStart(2, '0')}:${minutes}`);
  };

  return (
    <Popover>
      <PopoverTrigger>
        <InputGroup>
          <InputLeftElement pointerEvents="none">
            <Icon as={ClockIcon} color="gray.400" />
          </InputLeftElement>
          <Input value={value || ''} readOnly placeholder="HH:MM" />
          <InputRightElement>
            <Icon as={ChevronDownIcon} color="gray.400" />
          </InputRightElement>
        </InputGroup>
      </PopoverTrigger>
      <Portal>
        <PopoverContent width="200px">
          <PopoverArrow />
          <PopoverBody>
            <HStack justify="center" spacing={3}>
              <Input
                size="sm"
                width="50px"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="12"
                maxLength={2}
              />
              <Text>:</Text>
              <Input
                size="sm"
                width="50px"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                placeholder="00"
                maxLength={2}
              />
              <Select size="sm" value={period} onChange={(e) => setPeriod(e.target.value)}>
                <option>AM</option>
                <option>PM</option>
              </Select>
            </HStack>
            <Center mt={2}>
              <Button size="sm" colorScheme="blue" onClick={updateTime}>Set</Button>
            </Center>
          </PopoverBody>
        </PopoverContent>
      </Portal>
    </Popover>
  );
};

// Main Component
function TaskManager() {
  const user = authService.getCurrentUser();
  const userId = user?.id;
  const toast = useToast();
  const [activeTab, setActiveTab] = useState(0);
  const [activities, setActivities] = useState({ data: [], total: 0, stats: {}, recentInProgress: [] });
  const [grouped, setGrouped] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [createModal, setCreateModal] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    assignee_ids: [],
    start_date: '',
    end_date: '',
    start_time: '',
    end_time: '',
    is_recurring: false,
    recurrence_rule: '',
    recurrence_until: '',
  });

  const [selectedAssignees, setSelectedAssignees] = useState([]);
  const [rrule, setRrule] = useState(null);

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');

  useEffect(() => {
    setGrouped(
      statusOrder.reduce((acc, s) => {
        acc[s] = activities.data.filter(a => a.status === s).map(a => a.id);
        return acc;
      }, {})
    );
  }, [activities.data]);

  // Socket & Data Fetch (unchanged)
  useEffect(() => {
    const handleActivityUpdated = (updated) => {
      setActivities(prev => ({
        ...prev,
        data: prev.data.map(a => a.id === updated.id ? updated : a),
        recentInProgress: prev.recentInProgress.map(a => a.id === updated.id ? updated : a)
      }));
    };
    const handleActivityCreated = (newAct) => {
      setActivities(prev => ({
        ...prev,
        data: [newAct, ...prev.data],
        total: prev.total + 1,
      }));
    };
    const handleActivityDeleted = (id) => {
      setActivities(prev => ({
        ...prev,
        data: prev.data.filter(a => a.id !== id),
        total: prev.total - 1,
      }));
    };

    taskService.connectSocket(handleActivityUpdated, handleActivityCreated, handleActivityDeleted);
    return () => taskService.disconnectSocket();
  }, []);

  const fetchActivities = async () => {
    setLoading(true);
    try {
      const data = await taskService.getAllTasks(1, 50, { search: searchQuery });
      setActivities(data);
    } catch {
      toast({ title: 'Error', status: 'error' });
    }
    setLoading(false);
  };

  const fetchDashboard = async () => {
    setLoading(true);
    try {
      const data = await taskService.getDashboard();
      setActivities(prev => ({ ...prev, stats: data.globalStats, recentInProgress: data.recentInProgress }));
    } catch {
      toast({ title: 'Error', status: 'error' });
    }
    setLoading(false);
  };

  useEffect(() => {
    if (activeTab === 0) fetchDashboard();
    else if (activeTab === 1) fetchActivities();
    else fetchActivities({ assignee_id: userId });
  }, [activeTab, searchQuery]);

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over) return;
    const activeId = active.id;
    const overId = over.id;

    let sourceStatus = statusOrder.find(s => grouped[s]?.includes(activeId));
    let targetStatus = statusOrder.includes(overId) ? overId : statusOrder.find(s => grouped[s]?.includes(overId));

    if (!sourceStatus || sourceStatus === targetStatus) return;

    const sourceItems = grouped[sourceStatus].filter(id => id !== activeId);
    const targetItems = [...(grouped[targetStatus] || []), activeId];

    setGrouped(prev => ({ ...prev, [sourceStatus]: sourceItems, [targetStatus]: targetItems }));
    taskService.updateTaskStatus(activeId, targetStatus).catch(() => {
      setGrouped(prev => ({ ...prev, [sourceStatus]: [...prev[sourceStatus], activeId], [targetStatus]: prev[targetStatus].filter(id => id !== activeId) }));
    });
  };

  const loadAssigneesOptions = async (input, callback) => {
    if (input.length < 2) return callback([]);
    const data = await taskService.searchAssignees(input);
    callback(data.map(d => ({ value: d.id, label: `${d.username} (${d.email})` })));
  };

  const handleCreateTask = async () => {
    if (!formData.assignee_ids.length) return toast({ title: 'Select assignees', status: 'warning' });
    setLoading(true);
    try {
      await taskService.createTask({ ...formData, recurrence_rule: rrule?.toString() || '' });
      toast({ title: 'Activity Created', status: 'success' });
      setCreateModal(false);
      setFormData({ ...formData, title: '', description: '', assignee_ids: [], start_date: '', end_date: '', start_time: '', end_time: '' });
      setSelectedAssignees([]);
      setRrule(null);
    } catch {
      toast({ title: 'Error', status: 'error' });
    }
    setLoading(false);
  };

  const sensors = useSensors(useSensor(PointerSensor));

  return (
    <Box p={8} bg={useColorModeValue('gray.50', 'gray.900')} minH="100vh">
      <PageHeader
        title="Activity Management System"
        description="Organize, Assign, Track — Seamlessly"
      />

      <Tabs index={activeTab} onChange={setActiveTab} variant="enclosed-colored" mb={6}>
        <TabList justifyContent="center">
          {['Dashboard', 'Allocation Board', 'My Activities'].map((t, i) => (
            <Tab key={i} _selected={{ bg: COLORS.gradient, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>
              {t}
            </Tab>
          ))}
        </TabList>

        <TabPanels>
          <TabPanel>{/* Dashboard content (unchanged) */}</TabPanel>
          <TabPanel>
            <Flex justify="space-between" mb={4}>
              <Text fontSize="xl" fontWeight="bold">Drag & Drop Board</Text>
              <HStack>
                <Input placeholder="Search..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
                <Button leftIcon={<PlusIcon />} colorScheme="blue" onClick={() => setCreateModal(true)}>
                  Create Activity
                </Button>
              </HStack>
            </Flex>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <Flex overflowX="auto" gap={4} pb={4}>
                {statusOrder.map(status => (
                  <StatusColumn
                    key={status}
                    id={status}
                    title={status.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase())}
                    activities={activities.data.filter(a => a.status === status)}
                    items={grouped[status] || []}
                    onStatusUpdate={() => {}}
                    onDelete={() => {}}
                    onComment={() => {}}
                    color={statusColors[status]}
                    userId={userId}
                    toast={toast}
                  />
                ))}
              </Flex>
            </DndContext>
          </TabPanel>
          <TabPanel>{/* My Activities */}</TabPanel>
        </TabPanels>
      </Tabs>

      {/* CREATE MODAL - BEAUTIFUL UI */}
      <Modal isOpen={createModal} onClose={() => setCreateModal(false)} size="3xl">
        <ModalOverlay />
        <ModalContent bg={bgColor} maxW="900px">
          <ModalHeader color={useColorModeValue(COLORS.textPrimary, 'white')}>Create New Activity</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Grid templateColumns="repeat(2, 1fr)" gap={6}>
              {/* Left Column */}
              <GridItem>
                <VStack spacing={4} align="stretch">
                  <FormControl isRequired>
                    <FormLabel>Title</FormLabel>
                    <Input value={formData.title} onChange={e => setFormData({ ...formData, title: e.target.value })} />
                  </FormControl>

                  <FormControl isRequired>
                    <FormLabel>Description</FormLabel>
                    <Box border="1px solid" borderColor={borderColor} borderRadius="md">
                      <ReactQuill theme="snow" value={formData.description} onChange={v => setFormData({ ...formData, description: v })} />
                    </Box>
                  </FormControl>

                  <FormControl isRequired>
                    <FormLabel>Assignees</FormLabel>
                    <AsyncSelect
                      isMulti
                      value={selectedAssignees}
                      onChange={opts => {
                        setSelectedAssignees(opts);
                        setFormData({ ...formData, assignee_ids: opts.map(o => o.value) });
                      }}
                      loadOptions={loadAssigneesOptions}
                      placeholder="Search users..."
                    />
                  </FormControl>
                </VStack>
              </GridItem>

              {/* Right Column */}
              <GridItem>
                <VStack spacing={4} align="stretch">
                  <FormControl>
                    <FormLabel>Start Date & Time</FormLabel>
                    <HStack>
                      <DatePicker
                        selected={formData.start_date ? new Date(formData.start_date) : null}
                        onChange={date => setFormData({ ...formData, start_date: date.toISOString().split('T')[0] })}
                        dateFormat="MMM dd, yyyy"
                        placeholderText="Select date"
                        customInput={<Input />}
                      />
                      <TimeInputWithPopover
                        value={formData.start_time}
                        onChange={time => setFormData({ ...formData, start_time: time })}
                      />
                    </HStack>
                  </FormControl>

                  <FormControl>
                    <FormLabel>End Date & Time</FormLabel>
                    <HStack>
                      <DatePicker
                        selected={formData.end_date ? new Date(formData.end_date) : null}
                        onChange={date => setFormData({ ...formData, end_date: date.toISOString().split('T')[0] })}
                        dateFormat="MMM dd, yyyy"
                        placeholderText="Select date"
                        customInput={<Input />}
                      />
                      <TimeInputWithPopover
                        value={formData.end_time}
                        onChange={time => setFormData({ ...formData, end_time: time })}
                      />
                    </HStack>
                  </FormControl>

                  <Divider />

                  <FormControl>
                    <HStack justify="space-between">
                      <FormLabel>Recurring?</FormLabel>
                      <Switch isChecked={formData.is_recurring} onChange={e => setFormData({ ...formData, is_recurring: e.target.checked })} />
                    </HStack>
                  </FormControl>

                  {formData.is_recurring && (
                    <Box p={4} border="1px dashed" borderColor={COLORS.accent} borderRadius="md" bg="blue.50">
                      <Text fontWeight="bold" mb={2}>Recurrence Rule</Text>
                      <Stack spacing={3}>
                        <HStack>
                          <FormLabel minW="100px">Frequency</FormLabel>
                          <ChakraSelect onChange={e => setRrule(new RRule({ freq: RRule[e.target.value], interval: 1 }))}>
                            <option value="DAILY">Daily</option>
                            <option value="WEEKLY">Weekly</option>
                            <option value="MONTHLY">Monthly</option>
                          </ChakraSelect>
                        </HStack>
                        <HStack>
                          <FormLabel minW="100px">Until</FormLabel>
                          <DatePicker
                            selected={formData.recurrence_until ? new Date(formData.recurrence_until) : null}
                            onChange={date => setFormData({ ...formData, recurrence_until: date.toISOString().split('T')[0] })}
                            customInput={<Input />}
                          />
                        </HStack>
                        <Text fontSize="sm" color="gray.600">
                          Rule: {rrule ? rrulestr(rrule.toString()).toText() : 'None'}
                        </Text>
                      </Stack>
                    </Box>
                  )}
                </VStack>
              </GridItem>
            </Grid>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={() => setCreateModal(false)}>Cancel</Button>
            <Button colorScheme="blue" onClick={handleCreateTask} isLoading={loading}>
              Create Activity
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default TaskManager;