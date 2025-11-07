// src/components/TaskManager.jsx (FULL CORRECTED CODE)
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
  Alert,
  AlertIcon,
  AlertDescription,
  AlertTitle,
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
  ArrowPathIcon, // Replaced RepeatIcon with ArrowPathIcon (exists in outline)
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
// Removed TypeScript-only imports from `react-recurrence` to keep this file plain JS.
// We'll use small JS enums below to emulate necessary values.
import { MuiPickersUtilsProvider } from '@material-ui/pickers';
import DateFnsUtils from '@date-io/date-fns';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import PageHeader from '../components/layout/PageHeader'; // Assume this exists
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

// Small JS enums to mirror recurrence types (plain JS - not TypeScript)
const FrequencyType = {
  None: 'None',
  Hourly: 'Hourly',
  Daily: 'Daily',
  Weekly: 'Weekly',
  Monthly: 'Monthly',
  Annually: 'Annually',
};
const EndingConditionType = {
  None: 'None',
  EndDate: 'EndDate',
  OccurrencesNumber: 'OccurrencesNumber',
};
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
const ActivityCard = ({ activity, onStatusUpdate, onDelete, onEdit, onComment, userEmail, userId, toast, isOptimistic = false, isDragging = false }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [localStatus, setLocalStatus] = useState(activity.status);
  const [isLoading, setIsLoading] = useState(false);
  const [showStatusPopover, setShowStatusPopover] = useState(false);
  const { isOpen: deleteConfirmOpen, onOpen: onDeleteConfirmOpen, onClose: onDeleteConfirmClose } = useDisclosure();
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
  const handleDeleteConfirm = async () => {
    try {
      await taskService.deleteTask(activity.id);
      onDelete(activity.id);
      toast({ title: 'Activity Deleted', status: 'success', duration: 2000 });
    } catch (error) {
      toast({ title: 'Error Deleting Activity', status: 'error', duration: 2000 });
    }
    onDeleteConfirmClose();
  };
  const handleEdit = () => {
    onEdit(activity);
  };
  const isOverdue = activity.end_date && new Date(`${activity.end_date}T${activity.end_time || '23:59'}:00`) < new Date() && localStatus !== 'completed';
  return (
    <>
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
          <div dangerouslySetInnerHTML={{ __html: activity.description || '' }} style={{ fontSize: '0.875rem', color: useColorModeValue(COLORS.textSecondary, 'gray.300'), marginBottom: '0.5rem' }} />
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
                  aria-label="Edit"
                  icon={<Icon as={PencilSquareIcon} />}
                  size="sm"
                  isDisabled={isLoading}
                  onClick={handleEdit}
                />
                <IconButton
                  aria-label="Delete"
                  icon={<Icon as={XMarkIcon} />}
                  size="sm"
                  colorScheme="red"
                  variant="ghost"
                  isDisabled={isLoading}
                  onClick={onDeleteConfirmOpen}
                />
              </>
            )}
            <IconButton
              aria-label="Comment"
              icon={<Icon as={InformationCircleIcon} />}
              size="sm"
              isDisabled={isLoading}
              onClick={() => setCommentOpen(true)}
            />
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
        {/* Delete Confirmation */}
        <Modal isOpen={deleteConfirmOpen} onClose={onDeleteConfirmClose}>
          <ModalOverlay />
          <ModalContent>
            <ModalHeader>Confirm Delete</ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              <Text>Are you sure you want to delete "{activity.title}"? This action cannot be undone.</Text>
            </ModalBody>
            <ModalFooter>
              <Button variant="ghost" mr={3} onClick={onDeleteConfirmClose}>
                Cancel
              </Button>
              <Button colorScheme="red" onClick={handleDeleteConfirm} isLoading={isLoading}>
                Delete
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
      </MotionCard>
    </>
  );
};
const StatusColumn = ({ id, title, activities = [], onStatusUpdate, onDelete, onEdit, onComment, color, userEmail, userId, toast, items, showLatest = 2 }) => {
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
                    onEdit={onEdit}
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
                      <Td><div dangerouslySetInnerHTML={{ __html: activity.description || '' }} /></Td>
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
                              {/* Status buttons with keys */}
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
  const [editMode, setEditMode] = useState(false);
  const [editingActivityId, setEditingActivityId] = useState(null);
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
  const today = new Date();
  const nineAm = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 9, 0);
  const fivePm = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 17, 0);
  const defaultRecurrence = {
    startDate: today,
    endDate: today,
    frequency: FrequencyType.Weekly,
    numberOfRepetitions: 1,
    weekDaysRepetition: [],
    endingCondition: EndingConditionType.None,
    endingOccurrencesNumber: 0,
    isAllDay: false,
    startTime: nineAm,
    endTime: fivePm
  };
  const defaultNoneRecurrence = {
    ...defaultRecurrence,
    frequency: FrequencyType.None,
    endingCondition: EndingConditionType.None,
  };
  const [recurrence, setRecurrence] = useState(defaultNoneRecurrence);
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const activeTabRef = useRef(activeTab);
  // Utility functions for RRULE
  const formatDateForRrule = useCallback((dateInput) => {
    const date = typeof dateInput === 'string' ? new Date(dateInput + 'T00:00:00') : new Date(dateInput);
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    return `${year}${month}${day}T000000Z`;
  }, []);
  const generateRRule = useCallback((rec) => {
    if (rec.frequency === FrequencyType.None) return '';
  const freqMap = {
      [FrequencyType.Hourly]: 'HOURLY',
      [FrequencyType.Daily]: 'DAILY',
      [FrequencyType.Weekly]: 'WEEKLY',
      [FrequencyType.Monthly]: 'MONTHLY',
      [FrequencyType.Annually]: 'YEARLY',
    };
    let rrule = `FREQ=${freqMap[rec.frequency]}`;
    if (rec.numberOfRepetitions && rec.numberOfRepetitions > 1) {
      rrule += `;INTERVAL=${rec.numberOfRepetitions}`;
    }
    if (rec.frequency === FrequencyType.Weekly && rec.weekDaysRepetition.length > 0) {
      const daysMap = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
      const byDays = rec.weekDaysRepetition.map(d => daysMap[d]).join(',');
      if (byDays) rrule += `;BYDAY=${byDays}`;
    }
    if (rec.frequency === FrequencyType.Monthly || rec.frequency === FrequencyType.Annually) {
      const day = rec.startDate.getUTCDate();
      rrule += `;BYMONTHDAY=${day}`;
    }
    switch (rec.endingCondition) {
      case EndingConditionType.EndDate:
        if (rec.endDate) {
          rrule += `;UNTIL=${formatDateForRrule(rec.endDate)}`;
        }
        break;
      case EndingConditionType.OccurrencesNumber:
        if (rec.endingOccurrencesNumber > 0) {
          rrule += `;COUNT=${rec.endingOccurrencesNumber}`;
        }
        break;
    }
    return rrule;
  }, [formatDateForRrule]);
  const parseRRule = useCallback((rruleStr) => {
    const today = new Date();
  let rec = {
      ...defaultNoneRecurrence,
      startDate: today,
      endDate: today,
      startTime: nineAm,
      endTime: fivePm,
    };
    if (!rruleStr) return rec;
    const rruleMatch = rruleStr.match(/RRULE:?(.*)$/i);
    let rulePart = rruleMatch ? rruleMatch[1].trim() : rruleStr;
    const parts = rulePart.split(';');
    let freq = '';
    let interval = 1;
    let byday = '';
    let count = 0;
    let until = '';
    for (let part of parts) {
      const [key, val] = part.split('=').map(s => s.trim());
      if (!val) continue;
      switch (key.toUpperCase()) {
        case 'FREQ':
          freq = val;
          break;
        case 'INTERVAL':
          interval = parseInt(val, 10);
          break;
        case 'BYDAY':
          byday = val;
          break;
        case 'COUNT':
          count = parseInt(val, 10);
          rec.endingOccurrencesNumber = count;
          rec.endingCondition = EndingConditionType.OccurrencesNumber;
          break;
        case 'UNTIL':
          until = val;
          if (until.endsWith('Z')) until = until.slice(0, -1);
          if (until.length >= 14) until = until.substring(0, 8);
          const year = until.substring(0, 4);
          const mon = until.substring(4, 6);
          const day = until.substring(6, 8);
          rec.endDate = new Date(`${year}-${mon}-${day}T00:00:00`);
          rec.endingCondition = EndingConditionType.EndDate;
          break;
      }
    }
  const freqReverse = {
      HOURLY: FrequencyType.Hourly,
      DAILY: FrequencyType.Daily,
      WEEKLY: FrequencyType.Weekly,
      MONTHLY: FrequencyType.Monthly,
      YEARLY: FrequencyType.Annually,
    };
    if (freq && freqReverse[freq]) {
      rec.frequency = freqReverse[freq];
    }
    rec.numberOfRepetitions = interval;
    if (byday && rec.frequency === FrequencyType.Weekly) {
  const daysMap = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
      rec.weekDaysRepetition = byday.split(',').map(d => daysMap[d.toUpperCase()] || 0).filter(d => d >= 0 && d <= 6);
    }
    return rec;
  }, []);
  const getTimeDate = useCallback((timeStr) => {
    if (!timeStr) return null;
    try {
      const lowerTime = timeStr.toLowerCase();
      const match = lowerTime.match(/(\d{1,2}):(\d{2})\s*(am|pm)/);
      if (!match) return null;
      let hour = parseInt(match[1], 10);
      const min = parseInt(match[2], 10);
      const ampm = match[3];
      if (ampm === 'pm' && hour !== 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      const date = new Date(2000, 0, 1, hour, min);
      return isNaN(date.getTime()) ? null : date;
    } catch {
      return null;
    }
  }, []);
  const formatTimeForInput = useCallback((date) => {
    let hour = date.getHours();
    const min = date.getMinutes();
    const ampm = hour >= 12 ? 'pm' : 'am';
    hour = hour % 12;
    if (hour === 0) hour = 12;
    return `${hour}:${min.toString().padStart(2, '0')} ${ampm}`;
  }, []);
  const getRecurrenceSummary = useCallback((rec) => {
    if (rec.frequency === FrequencyType.None) return '';
  const freqTexts = {
      [FrequencyType.Hourly]: 'hour',
      [FrequencyType.Daily]: 'day',
      [FrequencyType.Weekly]: 'week',
      [FrequencyType.Monthly]: 'month',
      [FrequencyType.Annually]: 'year',
    };
    let text = `Every ${rec.numberOfRepetitions > 1 ? `${rec.numberOfRepetitions} ` : ''}${freqTexts[rec.frequency]}${rec.numberOfRepetitions > 1 ? 's' : ''}`;
    if (rec.frequency === FrequencyType.Weekly && rec.weekDaysRepetition.length > 0) {
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const days = rec.weekDaysRepetition.map(d => dayNames[d]).sort().join(', ');
      text += ` on ${days}`;
    } else if (rec.frequency === FrequencyType.Monthly || rec.frequency === FrequencyType.Annually) {
      text += ` on day ${rec.startDate.getUTCDate()}`;
    }
    return text;
  }, []);
  const handleRecurrenceChange = useCallback((updatedRecurrence) => {
    setRecurrence(updatedRecurrence);
    let finalRule = '';
    if (updatedRecurrence.frequency !== FrequencyType.None) {
      const rrulePart = generateRRule(updatedRecurrence);
      if (formData.start_date && rrulePart) {
        const dtstartStr = formatDateForRrule(formData.start_date);
        const dtstartRegex = /DTSTART:?[^;\s]+/i;
        if (dtstartRegex.test(rrulePart)) {
          finalRule = rrulePart.replace(dtstartRegex, `DTSTART:${dtstartStr}`);
        } else {
          finalRule = `DTSTART:${dtstartStr} ${rrulePart}`;
        }
      } else {
        finalRule = rrulePart;
      }
    }
    let until = '';
    if (updatedRecurrence.endingCondition === EndingConditionType.EndDate && updatedRecurrence.endDate) {
      until = updatedRecurrence.endDate.toISOString().split('T')[0];
    }
    setFormData(prev => ({
      ...prev,
      recurrence_rule: finalRule,
      recurrence_until: until,
    }));
    // Sync times if not all day
    if (!updatedRecurrence.isAllDay && updatedRecurrence.startTime && updatedRecurrence.endTime) {
      const startT = formatTimeForInput(updatedRecurrence.startTime);
      const endT = formatTimeForInput(updatedRecurrence.endTime);
      setFormData(p => ({ ...p, start_time: startT, end_time: endT }));
    }
  }, [formData.start_date, generateRRule, formatDateForRrule, formatTimeForInput]);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  useEffect(() => {
    setGrouped(statusOrder.reduce((acc, s) => {
      acc[s] = activities.data.filter(a => a.status === s).map(a => a.id).sort((a, b) => (a - b));
      return acc;
    }, {}));
  }, [activities.data]);
  // Socket - unchanged, but ensure URL is secure (wss:// backend)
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
      fetchActivities({ assignee_id: userId }); // Filter by user ID for "My Activities"
    }
  }, [activeTab, userId, searchQuery]);
  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over) return;
    const activeId = active.id;
    const overId = over.id;
    // Find source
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
      // over an item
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
      // Reorder within
      if (insertIndex === -1) return;
      const newItems = arrayMove(grouped[sourceStatus], sourceIndex, insertIndex);
      setGrouped(prev => ({ ...prev, [sourceStatus]: newItems }));
    } else {
      // Move to new status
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
        // Revert grouped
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
      // Update grouped optimistically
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
  const handleTimeChange = useCallback((time, field) => {
    if (time && !isNaN(time.getTime())) {
      const hour = time.getHours();
      const minutes = time.getMinutes();
      const ampm = hour >= 12 ? 'pm' : 'am';
      const hour12 = hour % 12 || 12;
      const timeStr = `${hour12}:${minutes.toString().padStart(2, '0')} ${ampm}`;
      setFormData(prev => ({ ...prev, [field]: timeStr }));
    } else {
      setFormData(prev => ({ ...prev, [field]: '' }));
    }
  }, []);
  // Sync start_date to recurrence startDate
  useEffect(() => {
    if (formData.is_recurring && formData.start_date) {
      const newStartDate = new Date(formData.start_date);
      const newRec = { ...recurrence, startDate: newStartDate };
      setRecurrence(newRec);
      handleRecurrenceChange(newRec);
    }
  }, [formData.start_date, formData.is_recurring, handleRecurrenceChange]);
  const validateForm = () => {
    const { title, description, start_date, end_date, start_time, end_time } = formData;
    if (!title.trim()) {
      toast({ title: 'Title is required', status: 'warning' });
      return false;
    }
    if (!description.trim()) {
      toast({ title: 'Description is required', status: 'warning' });
      return false;
    }
    if (!start_date) {
      toast({ title: 'Start date is required', status: 'warning' });
      return false;
    }
    if (!end_date) {
      toast({ title: 'End date is required', status: 'warning' });
      return false;
    }
    if (!start_time) {
      toast({ title: 'Start time is required', status: 'warning' });
      return false;
    }
    if (!end_time) {
      toast({ title: 'End time is required', status: 'warning' });
      return false;
    }
    if (formData.assignee_ids.length === 0) {
      toast({ title: 'Please select at least one assignee', status: 'warning' });
      return false;
    }
    return true;
  };
  const handleCreateOrUpdateTask = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;
    setLoading(true);
    try {
      if (editMode) {
        await taskService.updateTask(editingActivityId, formData);
        toast({
          title: 'Activity Updated Successfully',
          status: 'success',
          duration: 3000,
        });
        setEditMode(false);
        setEditingActivityId(null);
      } else {
        await taskService.createTask(formData);
        toast({
          title: 'Activity Created Successfully',
          description: 'Notifications and calendar sync in progress.',
          status: 'success',
          duration: 3000,
          isClosable: true,
        });
      }
      setCreateModal(false);
      resetForm();
      if (activeTab === 1) fetchActivities();
    } catch (error) {
      toast({ title: editMode ? 'Error Updating Activity' : 'Error Creating Activity', status: 'error' });
    }
    setLoading(false);
  };
  const resetForm = () => {
    setFormData({
      title: '', description: '', assignee_ids: [], start_date: '', end_date: '',
      start_time: '', end_time: '', is_recurring: false, recurrence_rule: '', recurrence_until: ''
    });
    setSelectedAssignees([]);
    setRecurrence(defaultNoneRecurrence);
    setEditMode(false);
    setEditingActivityId(null);
  };
  const handleEditActivity = (activity) => {
    const startTimeDate = getTimeDate(activity.start_time);
    const endTimeDate = getTimeDate(activity.end_time);
    const parsedRec = parseRRule(activity.recurrence_rule || '');
    const startD = new Date(activity.start_date);
    setRecurrence({
      ...parsedRec,
      startDate: startD,
      endDate: parsedRec.endDate || startD,
      startTime: startTimeDate || nineAm,
      endTime: endTimeDate || fivePm,
      isAllDay: !startTimeDate || !endTimeDate,
    });
    setFormData({
      title: activity.title,
      description: activity.description,
      assignee_ids: activity.assignees?.map(a => a.id) || [],
      start_date: activity.start_date,
      end_date: activity.end_date,
      start_time: activity.start_time || '',
      end_time: activity.end_time || '',
      is_recurring: !!activity.recurrence_rule,
      recurrence_rule: activity.recurrence_rule || '',
      recurrence_until: activity.recurrence_until || '',
    });
    setSelectedAssignees(activity.assignees?.map(a => ({ value: a.id, label: `${a.username} (${a.email})` })) || []);
    setEditMode(true);
    setEditingActivityId(activity.id);
    setCreateModal(true);
  };
  const handleDelete = async (id) => {
    try {
      await taskService.deleteTask(id);
      setActivities(prev => ({
        ...prev,
        data: prev.data.filter(a => a.id !== id),
        total: prev.total - 1,
      }));
      setGrouped(prev => {
        const newGrouped = { ...prev };
        Object.keys(newGrouped).forEach(status => {
          newGrouped[status] = newGrouped[status].filter(itemId => itemId !== id);
        });
        return newGrouped;
      });
      if (activeTab === 1) fetchActivities();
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
              <Td><div dangerouslySetInnerHTML={{ __html: activity.description || '' }} /></Td>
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
            {loading ? renderDashboardStats() /* with skeletons */ : renderDashboardStats()}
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
                <Button leftIcon={<PlusIcon />} colorScheme="blue" onClick={() => { resetForm(); setCreateModal(true); }}>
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
                      onEdit={handleEditActivity}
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
      {/* Create/Edit Modal */}
      <Modal isOpen={createModal} onClose={() => { setCreateModal(false); resetForm(); }} size="2xl">
        <ModalOverlay />
        <ModalContent bg={bgColor} maxH="90vh" overflow="hidden" borderRadius="lg" maxW={{ base: '95vw', md: '900px', lg: '900px' }}>
          <ModalHeader
            bg={gradientBg}
            color="white"
            px={5}
            py={3}
            borderTopLeftRadius="lg"
            borderTopRightRadius="lg"
          >
            {editMode ? 'Edit Activity' : 'Create New Activity'}
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody maxH="60vh" overflowY="auto" p={8}>
            <VStack spacing={3} align="stretch">
              <FormControl isRequired mb={3}>
                <FormLabel>Title</FormLabel>
                <Input
                  placeholder="Enter activity title"
                  value={formData.title}
                  onChange={(e) => setFormData({...formData, title: e.target.value})}
                />
              </FormControl>
              <FormControl isRequired mb={3}>
                <FormLabel>Description</FormLabel>
                <ReactQuill
                  theme="snow"
                  value={formData.description}
                  onChange={(val) => setFormData({...formData, description: val})}
                  placeholder="Enter description..."
                  style={{ minHeight: '100px' }}
                />
              </FormControl>
              <FormControl isRequired mb={4}>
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
                    onChange={(e) => {
                      const isEnabled = e.target.checked;
                      setFormData({...formData, is_recurring: isEnabled});
                      if (isEnabled) {
                        const startD = formData.start_date ? new Date(formData.start_date) : today;
                        const startT = getTimeDate(formData.start_time) || nineAm;
                        const endT = getTimeDate(formData.end_time) || fivePm;
                        const defRec = {
                          startDate: startD,
                          endDate: startD,
                          frequency: FrequencyType.Weekly,
                          numberOfRepetitions: 1,
                          weekDaysRepetition: [],
                          endingCondition: EndingConditionType.None,
                          endingOccurrencesNumber: 0,
                          isAllDay: false,
                          startTime: startT,
                          endTime: endT,
                        };
                        setRecurrence(defRec);
                        handleRecurrenceChange(defRec);
                      } else {
                        setRecurrence(defaultNoneRecurrence);
                        setFormData(prev => ({ ...prev, recurrence_rule: '', recurrence_until: '' }));
                      }
                    }}
                  />
                </Flex>
                <FormHelperText>Enable to set up repeating schedules with advanced options.</FormHelperText>
                {formData.is_recurring && (
                  <MotionBox
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    transition={{ duration: 0.3 }}
                    bg={useColorModeValue('gray.50', 'gray.700')}
                    p={4}
                    borderRadius="lg"
                    border="1px solid"
                    borderColor={COLORS.border}
                    mt={2}
                    boxShadow="sm"
                  >
                    <MuiPickersUtilsProvider utils={DateFnsUtils}>
                      <Recurrence
                        recurrence={recurrence}
                        onChange={handleRecurrenceChange}
                      >
                        <VStack spacing={4} align="stretch">
                          <Box>
                            <FormLabel mb={1}>Starts On</FormLabel>
                            <Recurrence.StartDateSelector />
                          </Box>
                          <Box>
                            <FormLabel mb={1}>Repeat</FormLabel>
                            <Recurrence.FrequencySelector />
                          </Box>
                          <Box>
                            <FormLabel mb={1}>Ends</FormLabel>
                            <Recurrence.EndingConditionSelector />
                          </Box>
                          <Box>
                            <FormLabel mb={1}>Time Settings</FormLabel>
                            <Recurrence.TimeSelector />
                          </Box>
                        </VStack>
                      </Recurrence>
                    </MuiPickersUtilsProvider>
                    {/* Improved Summary */}
                    <HStack spacing={2} justify="space-between" flexWrap="wrap" mt={3}>
                      {recurrence.frequency !== FrequencyType.None && (
                        <FormHelperText color={COLORS.primary} fontWeight="medium" m={0} w={{ base: "full", md: "auto" }}>
                          <Icon as={ArrowPathIcon} boxSize={3} mr={1} color={COLORS.primary} />
                          <Badge colorScheme="blue" variant="subtle" ml={1}>
                            {getRecurrenceSummary(recurrence)}
                          </Badge>
                        </FormHelperText>
                      )}
                      {recurrence.endingCondition === EndingConditionType.EndDate && recurrence.endDate && (
                        <FormHelperText color={COLORS.warning} fontWeight="medium" m={0} w={{ base: "full", md: "auto" }}>
                          <Icon as={CalendarIcon} boxSize={3} mr={1} color={COLORS.warning} />
                          <Badge colorScheme="orange" variant="subtle" ml={1}>
                            Until {recurrence.endDate.toLocaleDateString()}
                          </Badge>
                        </FormHelperText>
                      )}
                      {recurrence.endingCondition === EndingConditionType.OccurrencesNumber && recurrence.endingOccurrencesNumber > 0 && (
                        <FormHelperText color={COLORS.success} fontWeight="medium" m={0} w={{ base: "full", md: "auto" }}>
                          <Icon as={CheckIcon} boxSize={3} mr={1} color={COLORS.success} />
                          <Badge colorScheme="green" variant="subtle" ml={1}>
                            {recurrence.endingOccurrencesNumber} times
                          </Badge>
                        </FormHelperText>
                      )}
                    </HStack>
                  </MotionBox>
                )}
              </FormControl>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={() => { setCreateModal(false); resetForm(); }}>
              Cancel
            </Button>
            <Button colorScheme="blue" onClick={handleCreateOrUpdateTask} isDisabled={loading || formData.assignee_ids.length === 0}>
              {loading ? 'Saving...' : (editMode ? 'Update' : 'Create')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}
export default TaskManager;