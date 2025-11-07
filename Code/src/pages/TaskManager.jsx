// src/components/TaskManager.jsx (FULL CORRECTED CODE WITH CUSTOM CHAKRA RRULE GENERATOR)
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import { io } from "socket.io-client";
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
  Accordion,
  AccordionItem,
  AccordionButton,
  AccordionPanel,
  AccordionIcon,
  RadioGroup,
  Radio,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  NumberIncrementStepper,
  NumberDecrementStepper,
  Checkbox,
  CheckboxGroup,
  FormErrorMessage,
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
import { DndContext, closestCenter, useSensor, useSensors, PointerSensor, useDroppable } from '@dnd-kit/core';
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
import { RRule } from 'rrule'; // Core RRULE library for generation/parsing
import { useFormik } from 'formik';
import * as Yup from 'yup'; // Validation schema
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
};
const statusColors = {
  assigned: COLORS.primary,
  'in_progress': COLORS.secondary,
  'pending_review': COLORS.accent,
  completed: COLORS.success,
  'rejected_redo': COLORS.warning,
};
const statusOrder = ['assigned', 'in_progress', 'pending_review', 'completed', 'rejected_redo'];
// Sensors for drag-drop
function DragHandle() {
  return <Icon as={ArrowsPointingOutIcon} boxSize={4} cursor="grab" />;
}
const SortableItem = ({ id, children, ...props }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <Box ref={setNodeRef} style={style} {...attributes} {...listeners} {...props}>
      <DragHandle />
      {children}
    </Box>
  );
};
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
      <Td key={`skeleton-${i}`} borderColor="gray.200">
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
              <SkeletonRow key={`sk-col-${i}`} numCols={1} />
            ))}
          </Tbody>
        </ChakraTable>
      </Box>
    </CardBody>
  </MotionCard>
);
const ActivityCard = ({ activity, onStatusUpdate, onDelete, onComment, userEmail, userId, toast, isOptimistic = false, isDragging = false }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [localStatus, setLocalStatus] = useState(activity.status);
  const [isLoading, setIsLoading] = useState(false);
  const [showStatusPopover, setShowStatusPopover] = useState(false);
  // Permissions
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
    const previousStatus = localStatus;
    setLocalStatus(newStatus);
    setIsLoading(true);
    try {
      await taskService.updateTaskStatus(activity.id, newStatus);
      onStatusUpdate(activity.id, newStatus);
      toast({ title: 'Status Updated', status: 'success', duration: 2000 });
    } catch (error) {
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
      transition={{ duration: 0.2 }}
      mb={4}
      animate={isOptimistic ? { y: [-10, 0, 10, 0] } : {}}
      opacity={isDragging ? 0.8 : 1}
      textAlign="left"
      position="relative"
    >
      {isDragging && <Box position="absolute" top={0} left={0} right={0} bottom={0} bg="blue.500" opacity={0.2} borderRadius="lg" />}
      <CardHeader pb={2}>
        <Text fontSize="lg" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{activity.title}</Text>
        <Badge mt={2} bg={statusColors[localStatus]} color="white">{localStatus.replace('_', ' ').toUpperCase()}</Badge>
        {isOverdue && <Badge ml={2} bg={COLORS.danger} color="white">Overdue</Badge>}
        <Text mt={2} fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')}>
          <Icon as={CalendarIcon} boxSize={3} mr={1} />Due: {activity.end_date} {activity.end_time && `at ${activity.end_time}`}
        </Text>
        {activity.assignees && activity.assignees.length > 0 && (
          <HStack mt={1} wrap="wrap">
            {activity.assignees.map((assignee, idx) => (
              <Tag key={`assignee-tag-${activity.id}-${idx}`} size="sm" bg={COLORS.primary} color="white">
                <TagLabel>{assignee.username}</TagLabel>
              </Tag>
            ))}
          </HStack>
        )}
      </CardHeader>
      <CardBody pt={0}>
        <Text fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')} mb={2}>{activity.description}</Text>
        <Flex justify="center" gap={2}>
          {availableStatuses.length > 0 && (
            <Popover isOpen={showStatusPopover} onClose={() => setShowStatusPopover(false)}>
              <PopoverTrigger>
                <IconButton
                  aria-label="Update Status"
                  icon={<Icon as={PlayIcon} />}
                  size="sm"
                  isDisabled={isLoading}
                  onClick={() => setShowStatusPopover(!showStatusPopover)}
                />
              </PopoverTrigger>
              <Portal>
                <PopoverContent>
                  <PopoverArrow />
                  <PopoverBody>
                    {availableStatuses.map((s) => (
                      <Button
                        key={`status-btn-${s}`}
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
            <ReactQuill theme="snow" value={newComment} onChange={setNewComment} placeholder="Enter comment..." />
          </ModalBody>
          <ModalFooter>
            <Button onClick={handleCommentSubmit} isDisabled={isLoading || !newComment.trim()}>
              Submit
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </MotionCard>
  );
};
const StatusColumn = ({ id, title, activities = [], onStatusUpdate, onDelete, onComment, color, userEmail, userId, toast, items, showLatest = 2 }) => {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const droppable = useDroppable({ id });
  const orderedActivities = useMemo(() => {
    return items.map(itemId => activities.find(activity => activity.id === itemId)).filter(Boolean);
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
            </HStack>
          </Flex>
        </CardHeader>
        <CardBody p={4}>
          <Box
            ref={droppable.setNodeRef}
            style={droppable.style}
            height="500px"
            width="100%"
            overflowY="auto"
            sx={{
              '&::-webkit-scrollbar': { display: 'none' },
              'scrollbar-width': 'none',
              'ms-overflow-style': 'none',
            }}
          >
            <VStack spacing={4} align="stretch">
              {orderedActivities.map((activity) => (
                <SortableItem key={activity.id} id={activity.id}>
                  <ActivityCard
                    activity={activity}
                    onStatusUpdate={onStatusUpdate}
                    onDelete={onDelete}
                    onComment={onComment}
                    userEmail={userEmail}
                    userId={userId}
                    toast={toast}
                  />
                </SortableItem>
              ))}
            </VStack>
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
                    <Th color="white">Title</Th>
                    <Th color="white">Description</Th>
                    <Th color="white">Dates/Times</Th>
                    <Th color="white">Status</Th>
                    <Th color="white">Assignees</Th>
                    <Th color="white">Actions</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {activities.map((activity) => (
                    <Tr key={`modal-row-${activity.id}`}>
                      <Td>{activity.title}</Td>
                      <Td>{activity.description}</Td>
                      <Td>{activity.start_date} - {activity.end_date} {activity.start_time && `(${activity.start_time} - ${activity.end_time})`}</Td>
                      <Td><Badge colorScheme={activity.status}>{activity.status}</Badge></Td>
                      <Td>
                        <HStack>
                          {activity.assignees?.map((a, idx) => (
                            <Tag key={`modal-assignee-${activity.id}-${idx}`} size="sm" colorScheme="blue">
                              {a.username}
                            </Tag>
                          ))}
                        </HStack>
                      </Td>
                      <Td>
                        <Popover>
                          <PopoverTrigger>
                            <IconButton icon={<Icon as={InformationCircleIcon} />} size="sm" />
                          </PopoverTrigger>
                          <PopoverContent>
                            <PopoverBody>
                              {['in_progress', 'pending_review', 'completed', 'rejected_redo'].map((s) => (
                                <Button
                                  key={`modal-status-${s}`}
                                  variant="ghost"
                                  w="full"
                                  onClick={async () => {
                                    try {
                                      await taskService.updateTaskStatus(activity.id, s);
                                      onStatusUpdate(activity.id, s);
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
                        </Popover>
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </ChakraTable>
            </ModalBody>
          </ModalContent>
        </Modal>
      </MotionCard>
    </SortableContext>
  );
};
// Custom RRULE Frequency Map for RRule lib
const FREQUENCY_MAP = {
  DAILY: RRule.DAILY,
  WEEKLY: RRule.WEEKLY,
  MONTHLY: RRule.MONTHLY,
  YEARLY: RRule.YEARLY,
};
// Custom RRULE Day Map
const DAY_MAP = {
  SU: RRule.SU,
  MO: RRule.MO,
  TU: RRule.TU,
  WE: RRule.WE,
  TH: RRule.TH,
  FR: RRule.FR,
  SA: RRule.SA,
};
function TaskManager() {
  const user = authService.getCurrentUser();
  const userEmail = user?.email;
  const userId = user?.id;
  const isAllocator = user && user.role === 'allocator';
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
    // RRULE-specific fields
    frequency: 'WEEKLY',
    interval: 1,
    ends: 'never',
    until: '',
    count: 10,
    byday: [], // Array of day strings, e.g., ['MO', 'WE']
  });
  const [selectedAssignees, setSelectedAssignees] = useState([]);
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  useEffect(() => {
    setGrouped(statusOrder.reduce((acc, s) => {
      acc[s] = activities.data.filter(a => a.status === s).map(a => a.id).sort((a, b) => (a - b));
      return acc;
    }, {}));
  }, [activities.data]);
  // Socket handlers (unchanged)
  useEffect(() => {
    const handleActivityUpdated = (updatedActivity) => {
      setActivities(prev => ({
        ...prev,
        data: (prev.data || []).map(a => a.id === updatedActivity.id ? updatedActivity : a),
        recentInProgress: (prev.recentInProgress || []).map(a => a.id === updatedActivity.id ? updatedActivity : a)
      }));
      toast({ title: 'Activity Updated in Real-Time', status: 'info', duration: 2000 });
      if (activeTabRef.current === 0) fetchDashboard();
    };
    const handleActivityCreated = (newActivity) => {
      setActivities(prev => ({
        ...prev,
        data: [newActivity, ...(prev.data || [])],
        total: prev.total + 1,
        recentInProgress: [newActivity, ...(prev.recentInProgress || [])].filter(a => a.status === 'in_progress').slice(0, 5)
      }));
      if (activeTabRef.current === 1) fetchActivities();
      if (activeTabRef.current === 0) fetchDashboard();
    };
    const handleActivityDeleted = (activityId) => {
      setActivities(prev => ({
        ...prev,
        data: (prev.data || []).filter(a => a.id !== activityId),
        total: prev.total - 1,
        recentInProgress: (prev.recentInProgress || []).filter(a => a.id !== activityId)
      }));
      if (activeTabRef.current === 0) fetchDashboard();
    };
    taskService.connectSocket(handleActivityUpdated, handleActivityCreated, handleActivityDeleted);
    return () => taskService.disconnectSocket();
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
      fetchActivities({ assignee_id: userId });
    }
  }, [activeTab, userId, searchQuery]);
  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over) return;
    const activeId = active.id;
    const overId = over.id;
    let sourceStatus = null;
    let sourceIndex = -1;
    for (const status of statusOrder) {
      const index = grouped[status]?.indexOf(activeId);
      if (index > -1) {
        sourceStatus = status;
        sourceIndex = index;
        break;
      }
    }
    if (sourceStatus === null) return;
    let targetStatus = overId;
    let insertIndex = -1;
    if (!statusOrder.includes(overId)) {
      for (const status of statusOrder) {
        const index = grouped[status]?.indexOf(overId);
        if (index > -1) {
          targetStatus = status;
          insertIndex = index;
          break;
        }
      }
    }
    if (sourceStatus === targetStatus) {
      if (insertIndex === -1) return;
      const newItems = arrayMove(grouped[sourceStatus], sourceIndex, insertIndex);
      setGrouped(prev => ({ ...prev, [sourceStatus]: newItems }));
    } else {
      const optimisticUpdate = (newStatus) => {
        setActivities(prev => ({
          ...prev,
          data: prev.data.map(a => a.id === activeId ? { ...a, status: newStatus } : a),
          recentInProgress: ((prev.recentInProgress || []).map(a => a.id === activeId ? { ...a, status: newStatus } : a)).filter(a => a.status === 'in_progress')
        }));
      };
      optimisticUpdate(targetStatus);
      taskService.updateTaskStatus(activeId, targetStatus).catch((error) => {
        optimisticUpdate(sourceStatus);
        toast({ title: error.response?.data?.message || 'Error Updating Status', status: 'error', duration: 3000 });
        setGrouped(prev => {
          const reverted = { ...prev };
          const targetItems = [...(reverted[targetStatus] || [])];
          const removeIdx = targetItems.indexOf(activeId);
          if (removeIdx !== -1) {
            targetItems.splice(removeIdx, 1);
            reverted[targetStatus] = targetItems;
          }
          const sourceItems = [...reverted[sourceStatus]];
          sourceItems.splice(sourceIndex, 0, activeId);
          reverted[sourceStatus] = sourceItems;
          return reverted;
        });
      });
      setGrouped(prev => {
        const sourceItems = [...prev[sourceStatus]];
        sourceItems.splice(sourceIndex, 1);
        const targetItems = [...(prev[targetStatus] || [])];
        if (insertIndex === -1) {
          targetItems.push(activeId);
        } else {
          targetItems.splice(insertIndex, 0, activeId);
        }
        return {
          ...prev,
          [sourceStatus]: sourceItems,
          [targetStatus]: targetItems,
        };
      });
    }
  };
  // Assignee search for React Select (async)
  const loadAssigneesOptions = useCallback(async (inputValue, callback) => {
    if (inputValue.length < 2) {
      callback([]);
      return;
    }
    try {
      const data = await taskService.searchAssignees(inputValue);
      const options = data.map(d => ({ value: d.id, label: `${d.username} (${d.email})` }));
      callback(options);
    } catch {
      callback([]);
    }
  }, []);
  const handleAssigneesChange = (selected) => {
    setSelectedAssignees(selected);
    setFormData(prev => ({ ...prev, assignee_ids: selected.map(s => s.value) }));
  };
  // Time parsing helpers
  const getTimeDate = useCallback((timeStr) => {
    if (!timeStr) return null;
    try {
      const lowerTime = timeStr.toLowerCase();
      const match = lowerTime.match(/(\d{1,2}):(\d{2})\s*(am|pm)/);
      if (!match) return null;
      let hour = parseInt(match[1]);
      const min = parseInt(match[2]);
      const ampm = match[3];
      if (ampm === 'pm' && hour !== 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      const date = new Date(2000, 0, 1, hour, min);
      return isNaN(date.getTime()) ? null : date;
    } catch {
      return null;
    }
  }, []);
  const handleTimeChange = useCallback((time, field) => {
    if (time && !isNaN(time.getTime())) {
      const hour = time.getHours();
      const minutes = time.getMinutes();
      const ampm = hour >= 12 ? 'pm' : 'am';
      const hour12 = hour % 12 || 12;
      const timeStr = `${hour12}:${minutes.toString().padStart(2, '0')}${ampm}`;
      setFormData(prev => ({ ...prev, [field]: timeStr }));
    } else {
      setFormData(prev => ({ ...prev, [field]: '' }));
    }
  }, []);
  // Generate RRULE string from form data
  const generateRRuleString = useCallback((values, startDate) => {
    try {
      const dtstart = startDate ? new Date(startDate + 'T00:00:00') : new Date();
      const ruleOptions = {
        freq: FREQUENCY_MAP[values.frequency],
        interval: values.interval || 1,
        dtstart,
      };
      if (values.ends === 'until' && values.until) {
        ruleOptions.until = new Date(values.until + 'T23:59:59');
      } else if (values.ends === 'count' && values.count) {
        ruleOptions.count = values.count;
      }
      if (values.frequency === 'WEEKLY' && values.byday.length > 0) {
        ruleOptions.byweekday = values.byday.map(day => DAY_MAP[day]);
      }
      const rule = new RRule(ruleOptions);
      return rule.toString().replace(/^RRULE:/, ''); // Strip prefix for iCal format
    } catch (error) {
      toast({ title: 'Invalid Recurrence Rule', status: 'error', duration: 3000 });
      return '';
    }
  }, [toast]);
  // Parse UNTIL for display
  const parseUntil = useCallback((rruleStr) => {
    if (!rruleStr) return '';
    try {
      const rule = RRule.fromString(`RRULE:${rruleStr}`);
      if (rule.options.until) {
        const untilDate = new Date(rule.options.until);
        return untilDate.toISOString().split('T')[0];
      }
      return '';
    } catch {
      return '';
    }
  }, []);
  // Memoized initial values for stability
  const rruleInitialValues = useMemo(() => ({
    frequency: formData.frequency || 'WEEKLY',
    interval: formData.interval || 1,
    ends: formData.ends || 'never',
    until: formData.until || '',
    count: formData.count || 10,
    byday: formData.byday || [],
    start_date: formData.start_date || '',
  }), [formData.frequency, formData.interval, formData.ends, formData.until, formData.count, formData.byday, formData.start_date]);
  // RRULE Formik setup with Yup validation
  const rruleFormik = useFormik({
    initialValues: rruleInitialValues,
    enableReinitialize: true,
    validationSchema: Yup.object({
      frequency: Yup.string().oneOf(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']).required('Frequency is required'),
      interval: Yup.number().min(1, 'Interval must be at least 1').required('Interval is required'),
      ends: Yup.string().oneOf(['never', 'until', 'count']).required('End type is required'),
      until: Yup.string().when('ends', {
        is: 'until',
        then: (schema) => schema.required('End date is required').test('is-future-date', 'End date must be after start date', function (value) {
          const { start_date } = this.parent;
          if (!value || !start_date) return true;
          return new Date(value) > new Date(start_date);
        }),
        otherwise: (schema) => schema.notRequired(),
      }),
      count: Yup.number().when('ends', {
        is: 'count',
        then: (schema) => schema.min(1, 'Count must be at least 1').required('Count is required'),
        otherwise: (schema) => schema.notRequired(),
      }),
      byday: Yup.array().when('frequency', {
        is: 'WEEKLY',
        then: (schema) => schema.of(Yup.string().oneOf(['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'])),
        otherwise: (schema) => schema.notRequired(),
      }),
    }),
    onSubmit: (values) => {
      // Generate on submit or change
      const ruleStr = generateRRuleString(values, values.start_date);
      const until = parseUntil(ruleStr);
      setFormData(prev => ({
        ...prev,
        recurrence_rule: ruleStr,
        recurrence_until: until,
        frequency: values.frequency,
        interval: values.interval,
        ends: values.ends,
        until: values.until,
        count: values.count,
        byday: values.byday,
      }));
      toast({ title: 'Recurrence Rule Generated', status: 'success', duration: 2000 });
    },
    validateOnChange: true,
    validateOnBlur: true,
  });
  // Callback for triggering RRULE submit
  const handleRRuleSubmit = useCallback(() => {
    rruleFormik.submitForm();
  }, [rruleFormik]);
  // Sync start_date to trigger re-generation
  useEffect(() => {
    if (formData.is_recurring && formData.start_date) {
      handleRRuleSubmit();
    }
  }, [formData.start_date, formData.is_recurring, handleRRuleSubmit]);
  // Helper to get weekday abbr
  const getWeekdayAbbr = useCallback((dateStr) => {
    if (!dateStr) return null;
    const date = new Date(dateStr);
    const days = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    return days[date.getDay()];
  }, []);
  // Toggle recurring resets form
  const handleRecurringToggle = useCallback((isEnabled) => {
    if (isEnabled) {
      let newByday = formData.byday;
      if (formData.start_date) {
        const day = getWeekdayAbbr(formData.start_date);
        if (day) {
          newByday = [day];
        }
      }
      setFormData(prev => ({ ...prev, is_recurring: true, byday: newByday }));
    } else {
      rruleFormik.resetForm();
      setFormData(prev => ({ ...prev, is_recurring: false, recurrence_rule: '', recurrence_until: '', frequency: 'WEEKLY', interval: 1, ends: 'never', until: '', count: 10, byday: [] }));
    }
  }, [formData.start_date, formData.byday, rruleFormik, getWeekdayAbbr]);
  const handleCreateTask = async (e) => {
    e.preventDefault();
    if (formData.assignee_ids.length === 0) {
      toast({ title: 'Please select at least one assignee', status: 'warning' });
      return;
    }
    // Validate RRULE if recurring
    if (formData.is_recurring && !rruleFormik.isValid) {
      toast({ title: 'Please fix recurrence rule errors', status: 'warning' });
      handleRRuleSubmit();
      return;
    }
    setLoading(true);
    try {
      await taskService.createTask(formData);
      toast({
        title: 'Activity Created Successfully',
        description: 'Notifications and calendar sync in progress.',
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
      setCreateModal(false);
      setFormData({
        title: '', description: '', assignee_ids: [], start_date: '', end_date: '',
        start_time: '', end_time: '', is_recurring: false, recurrence_rule: '', recurrence_until: '',
        frequency: 'WEEKLY', interval: 1, ends: 'never', until: '', count: 10, byday: [],
      });
      setSelectedAssignees([]);
      rruleFormik.resetForm();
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
  // Dashboard stats cards (full)
  const renderDashboardStats = () => (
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
  );
  // Dashboard pie and table (full)
  const renderDashboardContent = () => (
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
                  <SkeletonRow key={`dash-table-${i}`} numCols={3} />
                ))}
              </Tbody>
            </ChakraTable>
          ) : (
            <ChakraTable variant="striped" colorScheme="gray">
              <Thead>
                <Tr bg="linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)">
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Title</Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Due Date</Th>
                  <Th color="white" borderBottom="1px solid white">Assignees</Th>
                </Tr>
              </Thead>
              <Tbody>
                {(activities.recentInProgress || []).map((activity) => (
                  <Tr key={`dash-row-${activity.id}`}>
                    <Td color={useColorModeValue(COLORS.textPrimary, 'white')}>{activity.title}</Td>
                    <Td>{activity.end_date}</Td>
                    <Td>
                      <HStack>
                        {activity.assignees?.map((a, idx) => (
                          <Tag key={`dash-assignee-${activity.id}-${idx}`} size="sm" colorScheme="blue">
                            {a.username}
                          </Tag>
                        ))}
                      </HStack>
                    </Td>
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
  );
  // My Activities table (full, with assignees)
  const renderMyActivities = () => (
    <ChakraTable variant="simple" colorScheme="gray">
      <Thead>
        <Tr bg="linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)">
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Title</Th>
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Description</Th>
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Due Date</Th>
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Status</Th>
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Assignees</Th>
          <Th color="white" borderBottom="1px solid white">Actions</Th>
        </Tr>
      </Thead>
      <Tbody>
        {(activities.data || []).map((activity) => {
          const isAllocatorForActivity = activity.allocator_id === userId;
          const availableStatusesForActivity = [];
          if (!isAllocatorForActivity) {
            availableStatusesForActivity.push('in_progress', 'pending_review');
          }
          if (isAllocatorForActivity) {
            availableStatusesForActivity.push('completed', 'rejected_redo');
          }
          return (
            <Tr key={`my-row-${activity.id}`}>
              <Td>{activity.title}</Td>
              <Td>{activity.description}</Td>
              <Td>{activity.end_date}</Td>
              <Td><Badge colorScheme={activity.status}>{activity.status}</Badge></Td>
              <Td>
                <HStack>
                  {activity.assignees?.map((a, idx) => (
                    <Tag key={`my-assignee-${activity.id}-${idx}`} size="sm" colorScheme="blue">
                      {a.username}
                    </Tag>
                  ))}
                </HStack>
              </Td>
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
                          {availableStatusesForActivity.map((s) => (
                            <Button
                              key={`my-status-${s}`}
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
  );
  const sensors = useSensors(useSensor(PointerSensor));
  return (
    <Box p={8} bg={useColorModeValue('gray.50', 'gray.900')} minH="100vh">
      <PageHeader
        title="Activity Management System"
        description="Streamline your team's productivity with intuitive task management."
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
            {loading ? renderDashboardStats() : renderDashboardStats()}
            {renderDashboardContent()}
          </TabPanel>
          {/* Allocation Board Tab */}
          <TabPanel>
            <Flex justify="space-between" mb={4}>
              <Text fontSize="xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>Drag & Drop Allocation Board</Text>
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
                {[...Array(5)].map((_, i) => <SkeletonStatusColumn key={`load-col-${i}`} />)}
              </Flex>
            ) : (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <Flex overflowX="auto" gap={4} pb={4}>
                  {statusOrder.map((status) => (
                    <StatusColumn
                      key={`col-${status}`}
                      id={status}
                      title={status.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase())}
                      activities={(activities.data || []).filter(a => a.status === status)}
                      items={grouped[status] || []}
                      onStatusUpdate={handleStatusUpdate}
                      onDelete={handleDelete}
                      onComment={handleComment}
                      color={statusColors[status]}
                      userEmail={userEmail}
                      userId={userId}
                      toast={toast}
                    />
                  ))}
                </Flex>
              </DndContext>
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
                    <Th color="white">
                      <Skeleton height="20px" width="80%" />
                    </Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {[...Array(5)].map((_, i) => (
                    <SkeletonRow key={`my-load-${i}`} numCols={6} />
                  ))}
                </Tbody>
              </ChakraTable>
            ) : (
              renderMyActivities()
            )}
          </TabPanel>
        </TabPanels>
      </Tabs>
      {/* Create Modal */}
      <Modal isOpen={createModal} onClose={() => setCreateModal(false)} size="2xl">
        <ModalOverlay />
        <ModalContent bg={bgColor} maxH="90vh" overflow="hidden" borderRadius="lg">
          <ModalHeader
            bg={gradientBg}
            color="white"
            px={5}
            py={3}
            borderTopLeftRadius="lg"
            borderTopRightRadius="lg"
          >
            Create New Activity
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody maxH="60vh" overflowY="auto" p={6}>
            <VStack spacing={3} align="stretch">
              <FormControl mb={3} isRequired>
                <FormLabel>Title</FormLabel>
                <Input
                  placeholder="Enter activity title"
                  value={formData.title}
                  onChange={(e) => setFormData({...formData, title: e.target.value})}
                />
              </FormControl>
              <FormControl mb={3}>
                <FormLabel>Description</FormLabel>
                <ReactQuill
                  theme="snow"
                  value={formData.description}
                  onChange={(val) => setFormData({...formData, description: val})}
                  placeholder="Enter description..."
                  style={{ minHeight: '100px' }}
                />
              </FormControl>
              <FormControl mb={4} isRequired>
                <FormLabel>Assignees</FormLabel>
                <AsyncSelect
                  isMulti
                  name="assignees"
                  value={selectedAssignees}
                  onChange={handleAssigneesChange}
                  loadOptions={loadAssigneesOptions}
                  placeholder="Search and select assignees..."
                  isSearchable
                  closeMenuOnSelect={false}
                  styles={{
                    control: (base) => ({ ...base, borderColor: COLORS.border, minHeight: '40px' }),
                    multiValue: (base) => ({ ...base, backgroundColor: COLORS.primary }),
                  }}
                />
                <FormHelperText>Select one or more users; they will all receive notifications.</FormHelperText>
              </FormControl>
              <Grid templateColumns={{ base: '1fr', md: '1fr 1fr' }} gap={2}>
                {/* Start Date & Time */}
                <FormControl isRequired>
                  <FormLabel>Start Date & Time</FormLabel>
                  <HStack spacing={2} align="flex-start">
                    <Box flex={1}>
                      <DatePicker
                        selected={formData.start_date ? new Date(formData.start_date) : null}
                        onChange={(date) => {
                          if (date) {
                            setFormData({...formData, start_date: date.toISOString().split('T')[0]});
                          }
                        }}
                        dateFormat="MMMM d, yyyy"
                        placeholderText="Select start date"
                        className="chakra-input"
                        wrapperClassName="w-full"
                        calendarClassName="bg-white rounded-lg shadow-lg border border-gray-200"
                      />
                    </Box>
                    <Box flex={0.6}>
                      <DatePicker
                        selected={getTimeDate(formData.start_time)}
                        onChange={(time) => handleTimeChange(time, 'start_time')}
                        showTimeSelect
                        showTimeSelectOnly
                        timeIntervals={1}
                        timeFormat="h:mm aa"
                        dateFormat="h:mm aa"
                        placeholderText="Start time"
                        className="chakra-input"
                        wrapperClassName="w-full"
                      />
                    </Box>
                  </HStack>
                </FormControl>
                {/* End Date & Time */}
                <FormControl isRequired>
                  <FormLabel>End Date & Time</FormLabel>
                  <HStack spacing={2} align="flex-start">
                    <Box flex={1}>
                      <DatePicker
                        selected={formData.end_date ? new Date(formData.end_date) : null}
                        onChange={(date) => {
                          if (date) {
                            setFormData({...formData, end_date: date.toISOString().split('T')[0]});
                          }
                        }}
                        dateFormat="MMMM d, yyyy"
                        placeholderText="Select end date"
                        className="chakra-input"
                        wrapperClassName="w-full"
                        calendarClassName="bg-white rounded-lg shadow-lg border border-gray-200"
                      />
                    </Box>
                    <Box flex={0.6}>
                      <DatePicker
                        selected={getTimeDate(formData.end_time)}
                        onChange={(time) => handleTimeChange(time, 'end_time')}
                        showTimeSelect
                        showTimeSelectOnly
                        timeIntervals={1}
                        timeFormat="h:mm aa"
                        dateFormat="h:mm aa"
                        placeholderText="End time"
                        className="chakra-input"
                        wrapperClassName="w-full"
                      />
                    </Box>
                  </HStack>
                </FormControl>
              </Grid>
              <FormControl>
                <Flex justify="space-between" align="center" mb={2}>
                  <FormLabel>Make Recurring?</FormLabel>
                  <Switch
                    isChecked={formData.is_recurring}
                    onChange={(e) => handleRecurringToggle(e.target.checked)}
                  />
                </Flex>
                <FormHelperText>Enable to set up repeating schedules with advanced options.</FormHelperText>
                {formData.is_recurring && (
                  <MotionBox
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.3 }}
                    bg={useColorModeValue('gray.50', 'gray.700')}
                    p={4}
                    borderRadius="lg"
                    border="1px solid"
                    borderColor={COLORS.border}
                    mt={2}
                    boxShadow="md"
                  >
                    <Text fontSize="sm" fontWeight="semibold" mb={3} color={COLORS.primary}>
                      <Icon as={ArrowPathIcon} boxSize={4} mr={2} /> Recurrence Schedule
                    </Text>
                    <form onSubmit={rruleFormik.handleSubmit}>
                      <Accordion defaultIndex={[0]} allowMultiple allowToggle>
                        {/* Frequency */}
                        <AccordionItem border="none" bg="white" borderRadius="md" mb={2} boxShadow="sm">
                          <AccordionButton p={3} _hover={{ bg: 'gray.100' }}>
                            <Box flex="1" textAlign="left" fontWeight="semibold">
                              Repeat Frequency
                            </Box>
                            <AccordionIcon />
                          </AccordionButton>
                          <AccordionPanel pb={4}>
                            <RadioGroup
                              name="frequency"
                              value={rruleFormik.values.frequency}
                              onChange={(val) => rruleFormik.setFieldValue('frequency', val)}
                            >
                              <HStack spacing={4} wrap="wrap">
                                <Radio value="DAILY" colorScheme="blue">
                                  <Text ml={2} fontSize="sm">Daily</Text>
                                </Radio>
                                <Radio value="WEEKLY" colorScheme="blue">
                                  <Text ml={2} fontSize="sm">Weekly</Text>
                                </Radio>
                                <Radio value="MONTHLY" colorScheme="blue">
                                  <Text ml={2} fontSize="sm">Monthly</Text>
                                </Radio>
                                <Radio value="YEARLY" colorScheme="blue">
                                  <Text ml={2} fontSize="sm">Yearly</Text>
                                </Radio>
                              </HStack>
                            </RadioGroup>
                            <FormErrorMessage mt={1}>{rruleFormik.errors.frequency}</FormErrorMessage>
                          </AccordionPanel>
                        </AccordionItem>
                        {/* Interval */}
                        <AccordionItem border="none" bg="white" borderRadius="md" mb={2} boxShadow="sm">
                          <AccordionButton p={3} _hover={{ bg: 'gray.100' }}>
                            <Box flex="1" textAlign="left" fontWeight="semibold">
                              Interval
                            </Box>
                            <AccordionIcon />
                          </AccordionButton>
                          <AccordionPanel pb={4}>
                            <Text fontSize="sm" color={COLORS.textSecondary} mb={2}>
                              Every <strong>{rruleFormik.values.interval}</strong> {rruleFormik.values.frequency?.toLowerCase()}s
                            </Text>
                            <NumberInput
                              name="interval"
                              value={rruleFormik.values.interval}
                              onChange={(val) => rruleFormik.setFieldValue('interval', parseInt(val))}
                              min={1}
                              max={99}
                            >
                              <NumberInputField />
                              <NumberInputStepper>
                                <NumberIncrementStepper />
                                <NumberDecrementStepper />
                              </NumberInputStepper>
                            </NumberInput>
                            <FormErrorMessage mt={1}>{rruleFormik.errors.interval}</FormErrorMessage>
                          </AccordionPanel>
                        </AccordionItem>
                        {/* Ends */}
                        <AccordionItem border="none" bg="white" borderRadius="md" mb={2} boxShadow="sm">
                          <AccordionButton p={3} _hover={{ bg: 'gray.100' }}>
                            <Box flex="1" textAlign="left" fontWeight="semibold">
                              Ends
                            </Box>
                            <AccordionIcon />
                          </AccordionButton>
                          <AccordionPanel pb={4}>
                            <RadioGroup
                              name="ends"
                              value={rruleFormik.values.ends}
                              onChange={(val) => rruleFormik.setFieldValue('ends', val)}
                            >
                              <VStack align="start" spacing={3}>
                                <Radio value="never" colorScheme="blue">
                                  <Text ml={2} fontSize="sm">Never</Text>
                                </Radio>
                                <Radio value="until" colorScheme="blue">
                                  <HStack ml={2}>
                                    <Text fontSize="sm">On date:</Text>
                                    <DatePicker
                                      selected={rruleFormik.values.until ? new Date(rruleFormik.values.until) : null}
                                      onChange={(date) => rruleFormik.setFieldValue('until', date?.toISOString().split('T')[0] || '')}
                                      dateFormat="MMMM d, yyyy"
                                      placeholderText="Select end date"
                                      className="chakra-input ml-2"
                                      wrapperClassName="w-48"
                                      minDate={new Date(formData.start_date || Date.now())}
                                    />
                                  </HStack>
                                  <FormErrorMessage>{rruleFormik.errors.until}</FormErrorMessage>
                                </Radio>
                                <Radio value="count" colorScheme="blue">
                                  <HStack ml={2}>
                                    <Text fontSize="sm">After:</Text>
                                    <NumberInput
                                      name="count"
                                      value={rruleFormik.values.count}
                                      onChange={(val) => rruleFormik.setFieldValue('count', parseInt(val))}
                                      min={1}
                                      max={999}
                                      ml={2}
                                      w={20}
                                    >
                                      <NumberInputField />
                                      <NumberInputStepper>
                                        <NumberIncrementStepper />
                                        <NumberDecrementStepper />
                                      </NumberInputStepper>
                                    </NumberInput>
                                    <Text fontSize="sm">occurrences</Text>
                                  </HStack>
                                  <FormErrorMessage>{rruleFormik.errors.count}</FormErrorMessage>
                                </Radio>
                              </VStack>
                            </RadioGroup>
                            <FormErrorMessage mt={1}>{rruleFormik.errors.ends}</FormErrorMessage>
                          </AccordionPanel>
                        </AccordionItem>
                        {/* By Day (Weekly Only) */}
                        {rruleFormik.values.frequency === 'WEEKLY' && (
                          <AccordionItem border="none" bg="white" borderRadius="md" mb={2} boxShadow="sm">
                            <AccordionButton p={3} _hover={{ bg: 'gray.100' }}>
                              <Box flex="1" textAlign="left" fontWeight="semibold">
                                Repeat On Days (Weekly)
                              </Box>
                              <AccordionIcon />
                            </AccordionButton>
                            <AccordionPanel pb={4}>
                              <CheckboxGroup
                                value={rruleFormik.values.byday}
                                onChange={(val) => rruleFormik.setFieldValue('byday', val)}
                              >
                                <Grid templateColumns="repeat(4, 1fr)" gap={2}>
                                  {['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].map((day) => (
                                    <Checkbox key={day} value={day} colorScheme="blue" size="sm">
                                      {day}
                                    </Checkbox>
                                  ))}
                                </Grid>
                              </CheckboxGroup>
                              <FormErrorMessage mt={1}>{rruleFormik.errors.byday}</FormErrorMessage>
                            </AccordionPanel>
                          </AccordionItem>
                        )}
                      </Accordion>
                      <Button
                        type="submit"
                        colorScheme="blue"
                        mt={4}
                        leftIcon={<Icon as={CheckIcon} />}
                        size="sm"
                        isLoading={rruleFormik.isSubmitting}
                        isDisabled={!rruleFormik.isValid || rruleFormik.isSubmitting}
                      >
                        Generate Recurrence Rule
                      </Button>
                      {formData.recurrence_rule && (
                        <HStack mt={3} spacing={2}>
                          <Icon as={CheckIcon} boxSize={4} color={COLORS.success} />
                          <Badge colorScheme="blue" fontSize="xs" maxW="full">
                            {formData.recurrence_rule}
                          </Badge>
                          {formData.recurrence_until && (
                            <Badge colorScheme="orange" fontSize="xs">
                              Until: {formData.recurrence_until}
                            </Badge>
                          )}
                        </HStack>
                      )}
                    </form>
                  </MotionBox>
                )}
              </FormControl>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={() => setCreateModal(false)}>
              Cancel
            </Button>
            <Button
              colorScheme="blue"
              onClick={handleCreateTask}
              isDisabled={formData.assignee_ids.length === 0 || loading || (formData.is_recurring && !rruleFormik.isValid)}
              isLoading={loading}
            >
              {loading ? 'Creating...' : 'Create'}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}
export default TaskManager;