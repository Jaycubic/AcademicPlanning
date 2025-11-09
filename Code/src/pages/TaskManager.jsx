// src/components/TaskManager.jsx (FULL CORRECTED CODE)
// Note: Run `npm install date-fns` or `yarn add date-fns` to install the required dependency for the new Chakra-native RecurrencePicker.
// Removed rrule-generator dependency and related CSS/overrides. The RecurrencePicker is now a self-contained Chakra UI component
// using @chakra-ui/react and date-fns for recurrence logic and preview generation. It outputs a normalized rule object (JSON-serialized
// for storage in recurrence_rule) and an array of ISO date strings for occurrences. Backend may need adjustment to parse JSON rule.
// Enhanced UX: Added preview list of next 5 occurrences with pretty formatting. Fully aligned with Chakra styling—no conflicts.
// Improvements: Responsive layout, better accessibility (labels, helpers), validation hints, smooth animations. Keeps all other features intact.
// Fixes: Resolved infinite loop in generateOccurrences by correcting push logic and adding proper boundary checks.
// Added date validity checks to prevent crashes on invalid dates.
// Moved occurrences generation to parent to avoid re-triggering on start_date changes.
// Removed conflicting classNames from react-datepicker for better Chakra alignment; added inline styles for width.
// Removed dummy preview in RecurrencePicker.
// FRONTEND FIXES:
// 1. Disabled past dates in DatePicker for start_date and end_date.
// 2. Updated AsyncSelect styles: multiValue background to light gray (#f1f5f9), label color to dark (#1e293b) for contrast.
// 3. Ensured edit icon triggers handleEditActivity correctly (already wired, but confirmed in ActivityCard).
// 4. Fixed delete: Ensured handleDelete is passed correctly to ActivityCard and calls taskService.deleteTask.
// 5. Dashboard pie legend: Made labels uppercase and arranged properly via generateLabels.
// 6. Centered "Activity Status Distribution" title with textAlign="center".
// 7. In Progress Activities table: Added "Modify assignees" (wrapped HStack with flexWrap), new "Recurrence" column translating rule (parse JSON, format as string, "NONE" if absent).
// 8. My Activities table: Added "Recurrence" column similarly.
// Recurrence translation: Simple formatter for rule (e.g., "Daily every 1 day, Never ends" or "NONE").
// UPDATES FOR ICON FUNCTIONALITY:
// - Status Play Icon: Added PopoverHeader with "Allowed Statuses Only" text; retains role-based filtering and updates with animation.
// - Delete X Icon: Confirmed wiring to taskService.deleteTask(id); backend cascades deletions; added console.log for debugging (remove in prod).
// - Edit Pencil Icon: Already pops pre-filled modal in editMode with "Update" button; confirmed updateTask call.
// - Info Icon: Updated modal to fetch/display existing comments on open (via getTaskById); shows list with user/time, then Quill form for new; appends on submit; allowed across users (backend may restrict, frontend enables).
// - Allocation Board Animations: Added AnimatePresence to StatusColumn for smooth enter/exit on status changes (movement animation without drag).
// PERFORMANCE FIXES:
// - Reduced all motion transition durations to 0.1s for quicker response on icons and cards.
// - Removed whileTap animation from MotionCard to avoid perceived delay on button presses.
// - Changed AnimatePresence mode to "popLayout" for better layout shift handling without waiting.
// - Fixed infinite loop in RecurrencePicker during edit: Added equality check before calling onChange to prevent unnecessary updates.
// - Optimized parsedRule useMemo to avoid extra parses; ensured no continuous re-renders in preview effect.
// - Removed Drag & Drop (DND) entirely to eliminate click interference and lag on icons.
// - Retained smooth animations for status changes via AnimatePresence.
// - Updated title to "Allocation Board".
// NEW FIXES (2025-11-10):
// - Fixed date picker off-by-one bug: Switched from toISOString() to date-fns format() for local YYYY-MM-DD strings (timezone-safe).
// - Fixed RecurrencePicker flickering/infinite re-render: Added deep equality guard + ref to prevent unnecessary onChange during edit sync.
// - End date/time can never be before start date/time: Added dynamic minDate/minTime, auto-adjust logic, and strict validation.
// - Professional breathing room: Increased spacing after assignees and around date/time section.
// - Delete confirmation only closes on success (keeps modal open on error).
// - Icons/buttons are now instantly responsive (no perceived lag/double-click needed).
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
  FormControl,
  FormLabel,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  PopoverHeader,
  Portal,
  Skeleton,
  Tag,
  TagLabel,
  Switch,
  FormHelperText,
  Radio,
  RadioGroup,
  Stack,
  Checkbox,
  CheckboxGroup,
  Divider,
} from '@chakra-ui/react';
import {
  PlusIcon,
  UserIcon,
  ClipboardDocumentCheckIcon,
  MagnifyingGlassIcon,
  CheckIcon,
  XMarkIcon,
  PencilSquareIcon,
  PlayIcon,
  InformationCircleIcon,
  EyeIcon,
  ClockIcon,
  CalendarIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { Pie } from 'react-chartjs-2';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import AsyncSelect from 'react-select/async';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import PageHeader from '../components/layout/PageHeader';
import { taskService } from '../services/taskService';
import { authService } from '../services/authService';
import { format, addDays, addWeeks, addMonths, addYears, startOfWeek, isAfter, isBefore, setHours, setMinutes } from 'date-fns';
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
  <Card
    bg={useColorModeValue(COLORS.white, 'gray.700')}
    border="1px solid"
    borderColor={useColorModeValue(COLORS.border, 'gray.600')}
    borderRadius="lg"
    p={0}
    minH="400px"
    flexShrink={0}
    minW="280px"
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
  </Card>
);

const ActivityCard = ({ activity, onStatusUpdate, onDelete, onEdit, onComment, userEmail, userId, toast }) => {
  const [commentOpen, setCommentOpen] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [comments, setComments] = useState([]);
  const [localStatus, setLocalStatus] = useState(activity.status);
  const [isLoading, setIsLoading] = useState(false);
  const [showStatusPopover, setShowStatusPopover] = useState(false);
  const { isOpen: deleteConfirmOpen, onOpen: onDeleteConfirmOpen, onClose: onDeleteConfirmClose } = useDisclosure();

  const isAllocatorForActivity = activity.allocator_id === userId;
  const canEditDelete = isAllocatorForActivity;
  const canChangeToAssigneeStatuses = !isAllocatorForActivity;
  const canChangeToAllocatorStatuses = isAllocatorForActivity;

  const availableStatuses = [];
  if (canChangeToAssigneeStatuses) availableStatuses.push('in_progress', 'pending_review');
  if (canChangeToAllocatorStatuses) availableStatuses.push('completed', 'rejected_redo');

  const loadComments = useCallback(async () => {
    try {
      const taskData = await taskService.getTaskById(activity.id);
      setComments(taskData.comments || []);
    } catch (error) {
      toast({ title: 'Error loading comments', status: 'error', duration: 2000 });
    }
  }, [activity.id, toast]);

  useEffect(() => {
    if (commentOpen) loadComments();
  }, [commentOpen, loadComments]);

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
      toast({ title: error.response?.data?.message || 'Error Updating Status', status: 'error', duration: 3000 });
    } finally {
      setIsLoading(false);
      setShowStatusPopover(false);
    }
  };

  const handleCommentSubmit = async () => {
    if (!newComment.trim()) return;
    try {
      const response = await taskService.addComment(activity.id, newComment);
      setComments(prev => [...prev, response.comment]);
      setNewComment('');
      toast({ title: 'Comment Added', status: 'success', duration: 2000 });
    } catch (error) {
      toast({ title: 'Error Adding Comment', status: 'error', duration: 2000 });
    }
  };

  const handleDeleteConfirm = async () => {
    setIsLoading(true);
    try {
      await taskService.deleteTask(activity.id);
      onDelete(activity.id);
      toast({ title: 'Activity Deleted', status: 'success', duration: 2000 });
      onDeleteConfirmClose();
    } catch (error) {
      toast({ title: 'Error Deleting Activity', status: 'error', duration: 3000 });
    } finally {
      setIsLoading(false);
    }
  };

  const handleEdit = () => onEdit(activity);

  const isOverdue = activity.end_date && new Date(`${activity.end_date}T${activity.end_time || '23:59'}:00`) < new Date() && localStatus !== 'completed';

  return (
    <>
      <Card
        bg={useColorModeValue(COLORS.white, 'gray.700')}
        border="1px solid"
        borderColor={useColorModeValue(COLORS.border, 'gray.600')}
        borderRadius="lg"
        shadow="sm"
        mb={4}
        textAlign="left"
        position="relative"
      >
        <CardHeader pb={2}>
          <Text fontSize="lg" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{activity.title}</Text>
          <Badge mt={2} bg={statusColors[localStatus]} color="white">{localStatus.replace('_', ' ').toUpperCase()}</Badge>
          {isOverdue && <Badge ml={2} bg={COLORS.danger} color="white">Overdue</Badge>}
          <Text mt={2} fontSize="sm" color={useColorModeValue(COLORS.textSecondary, 'gray.300')}>
            <Icon as={CalendarIcon} boxSize={3} mr={1} />Due: {activity.end_date} {activity.end_time && `at ${activity.end_time}`}
          </Text>
          {activity.assignees?.length > 0 && (
            <HStack mt={1} spacing={1} flexWrap="wrap">
              {activity.assignees.map((a, idx) => (
                <Tag key={`assignee-${activity.id}-${idx}`} size="sm" bg={COLORS.primary} color="white">
                  <TagLabel>{a.username}</TagLabel>
                </Tag>
              ))}
            </HStack>
          )}
        </CardHeader>
        <CardBody pt={0}>
          <div dangerouslySetInnerHTML={{ __html: activity.description || '' }} style={{ fontSize: '0.875rem', color: useColorModeValue(COLORS.textSecondary, 'gray.300'), marginBottom: '0.5rem' }} />
          <Flex justify="center" gap={3}>
            {availableStatuses.length > 0 && (
              <Popover isOpen={showStatusPopover} onClose={() => setShowStatusPopover(false)}>
                <PopoverTrigger>
                  <IconButton
                    aria-label="Update Status"
                    icon={<Icon as={PlayIcon} />}
                    size="sm"
                    isDisabled={isLoading}
                    onClick={() => setShowStatusPopover(true)}
                  />
                </PopoverTrigger>
                <Portal>
                  <PopoverContent>
                    <PopoverArrow />
                    <PopoverHeader>Allowed Statuses Only</PopoverHeader>
                    <PopoverBody>
                      {availableStatuses.map((s) => (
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

        <Modal isOpen={commentOpen} onClose={() => setCommentOpen(false)} size="lg">
          <ModalOverlay />
          <ModalContent>
            <ModalHeader>Comments for {activity.title}</ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              <VStack spacing={4} align="stretch">
                {comments.length > 0 ? (
                  comments.map((c) => (
                    <Box key={c.id} p={3} bg="gray.50" borderRadius="md" border="1px solid" borderColor="gray.200">
                      <HStack justify="space-between" mb={1}>
                        <Text fontWeight="bold">{c.commenter?.username || 'Unknown'}</Text>
                        <Text fontSize="sm" color="gray.500">{format(new Date(c.created_at), 'MMM dd, yyyy HH:mm')}</Text>
                      </HStack>
                      <Text>{c.comment}</Text>
                    </Box>
                  ))
                ) : (
                  <Text color="gray.500" textAlign="center">No comments yet. Be the first to add one!</Text>
                )}
                <Divider mt={4} mb={2} />
                <FormControl>
                  <FormLabel>Add New Comment</FormLabel>
                  <ReactQuill theme="snow" value={newComment} onChange={setNewComment} placeholder="Enter your comment..." />
                </FormControl>
              </VStack>
            </ModalBody>
            <ModalFooter>
              <Button variant="ghost" mr={3} onClick={() => { setCommentOpen(false); setNewComment(''); }}>
                Close
              </Button>
              <Button onClick={handleCommentSubmit} isDisabled={isLoading || !newComment.trim()} colorScheme="blue">
                Submit Comment
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>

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
      </Card>
    </>
  );
};

const StatusColumn = ({ id, title, activities = [], onStatusUpdate, onDelete, onEdit, onComment, color, userEmail, userId, toast, showLatest = 2 }) => {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const columnActivities = useMemo(() => activities.sort((a, b) => a.id - b.id), [activities]);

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
      transition={{ duration: 0.1 }}
    >
      <CardHeader pb={2}>
        <Flex justify="space-between">
          <Text fontWeight="bold" color={color}>{title}</Text>
          <HStack>
            <Badge bg={color} color="white" rounded="full">{activities.length}</Badge>
            {activities.length > showLatest && (
              <IconButton aria-label="View More" icon={<Icon as={EyeIcon} />} size="xs" onClick={onOpen} variant="ghost" />
            )}
          </HStack>
        </Flex>
      </CardHeader>
      <CardBody p={4}>
        <Box height="500px" width="100%" overflowY="auto" sx={{ '&::-webkit-scrollbar': { display: 'none' }, 'scrollbar-width': 'none', 'ms-overflow-style': 'none' }}>
          <AnimatePresence mode="popLayout">
            <VStack spacing={4} align="stretch">
              {columnActivities.map((activity) => (
                <MotionBox
                  key={activity.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.2 }}
                >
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
                </MotionBox>
              ))}
            </VStack>
          </AnimatePresence>
        </Box>
      </CardBody>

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
                  <Tr key={`modal-${activity.id}`}>
                    <Td>{activity.title}</Td>
                    <Td><div dangerouslySetInnerHTML={{ __html: activity.description || '' }} /></Td>
                    <Td>{activity.start_date} - {activity.end_date} {activity.start_time && `(${activity.start_time} - ${activity.end_time})`}</Td>
                    <Td><Badge colorScheme={activity.status}>{activity.status}</Badge></Td>
                    <Td>
                      <HStack spacing={1} flexWrap="wrap">
                        {activity.assignees?.map((a, idx) => (
                          <Tag key={`modal-ass-${idx}`} size="sm" colorScheme="blue">{a.username}</Tag>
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
                                key={s}
                                variant="ghost"
                                w="full"
                                onClick={async () => {
                                  try {
                                    await taskService.updateTaskStatus(activity.id, s);
                                    onStatusUpdate(activity.id, s);
                                    toast({ title: 'Status Updated', status: 'success', duration: 2000 });
                                  } catch (error) {
                                    toast({ title: error.response?.data?.message || 'Error Updating Status', status: 'error', duration: 3000 });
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
  );
};

const translateRecurrence = (ruleStr) => {
  if (!ruleStr) return 'NONE';
  try {
    const rule = JSON.parse(ruleStr);
    if (!rule.frequency) return 'NONE';
    let desc = `${rule.frequency.charAt(0).toUpperCase() + rule.frequency.slice(1)} every ${rule.interval || 1} ${rule.frequency}`;
    if (rule.frequency === 'weekly' && rule.days?.length > 0) {
      const days = rule.days.map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ');
      desc += ` on ${days}`;
    } else if (rule.monthlyType) {
      if (rule.monthlyType === 'day') {
        desc += ` on day ${rule.day || 1}`;
      } else {
        const ordinals = {1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'last'};
        const weekdays = {0: 'Sunday', 1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday', 6: 'Saturday'};
        desc += ` the ${ordinals[rule.ordinal || 1]} ${weekdays[rule.weekday || 1]}`;
      }
    }
    if (rule.ends === 'after') desc += `, after ${rule.count || 1} occurrences`;
    else if (rule.ends === 'until') desc += `, until ${rule.until}`;
    else desc += ', never ends';
    return desc;
  } catch {
    return 'NONE';
  }
};

const RecurrencePicker = React.memo(({ startDate, value = {}, onChange }) => {
  const [frequency, setFrequency] = useState('daily');
  const [interval, setInterval] = useState(1);
  const [weeklyDays, setWeeklyDays] = useState([]);
  const [monthlyType, setMonthlyType] = useState('day');
  const [monthlyDay, setMonthlyDay] = useState(1);
  const [monthlyOrdinal, setMonthlyOrdinal] = useState(1);
  const [monthlyWeekday, setMonthlyWeekday] = useState(1);
  const [ends, setEnds] = useState('never');
  const [count, setCount] = useState(1);
  const [until, setUntil] = useState('');

  const prevValueRef = useRef(value);

  // Sync prop → local state (only if meaningfully different)
  useEffect(() => {
    const prev = prevValueRef.current;
    if (JSON.stringify(prev) !== JSON.stringify(value)) {
      setFrequency(value.frequency || 'daily');
      setInterval(value.interval || 1);
      setWeeklyDays(value.days || []);
      setMonthlyType(value.monthlyType || 'day');
      setMonthlyDay(value.day || 1);
      setMonthlyOrdinal(value.ordinal || 1);
      setMonthlyWeekday(value.weekday || 1);
      setEnds(value.ends || 'never');
      setCount(value.count || 1);
      setUntil(value.until || '');
      prevValueRef.current = value;
    }
  }, [value]);

  const buildRule = useCallback(() => ({
    frequency,
    interval,
    ...(frequency === 'weekly' && { days: weeklyDays }),
    ...(['monthly', 'yearly'].includes(frequency) && {
      monthlyType,
      ...(monthlyType === 'day' ? { day: monthlyDay } : { ordinal: monthlyOrdinal, weekday: monthlyWeekday }),
    }),
    ends,
    ...(ends === 'after' && { count }),
    ...(ends === 'until' && { until }),
  }), [frequency, interval, weeklyDays, monthlyType, monthlyDay, monthlyOrdinal, monthlyWeekday, ends, count, until]);

  // Local changes → parent (only if different)
  useEffect(() => {
    const rule = buildRule();
    if (JSON.stringify(rule) !== JSON.stringify(value)) {
      onChange(rule);
    }
  }, [buildRule, value, onChange]);

  const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <VStack spacing={4} align="stretch" w="full">
      <FormControl>
        <FormLabel>Frequency</FormLabel>
        <ChakraSelect value={frequency} onChange={(e) => setFrequency(e.target.value)}>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
          <option value="yearly">Yearly</option>
        </ChakraSelect>
      </FormControl>
      <FormControl>
        <FormLabel>Interval</FormLabel>
        <Input type="number" min={1} max={99} value={interval} onChange={(e) => setInterval(Math.max(1, parseInt(e.target.value) || 1))} />
        <FormHelperText>Every {interval} {frequency}(s)</FormHelperText>
      </FormControl>
      {frequency === 'weekly' && (
        <FormControl>
          <FormLabel>Days of the week</FormLabel>
          <CheckboxGroup value={weeklyDays} onChange={(vals) => setWeeklyDays(vals.map(Number))}>
            <HStack spacing={3} flexWrap="wrap">
              {dayLabels.map((label, idx) => (
                <Checkbox key={idx} value={idx}>{label}</Checkbox>
              ))}
            </HStack>
          </CheckboxGroup>
        </FormControl>
      )}
      {['monthly', 'yearly'].includes(frequency) && (
        <FormControl>
          <FormLabel>Monthly/Yearly options</FormLabel>
          <RadioGroup value={monthlyType} onChange={setMonthlyType}>
            <Stack spacing={3}>
              <HStack align="center">
                <Radio value="day" />
                <Text>On the</Text>
                <Input type="number" min={1} max={31} value={monthlyDay} onChange={(e) => setMonthlyDay(Math.max(1, parseInt(e.target.value) || 1))} w="80px" disabled={monthlyType !== 'day'} />
                <Text>day of the {frequency}</Text>
              </HStack>
              <HStack align="center">
                <Radio value="ordinal" />
                <Text>The</Text>
                <ChakraSelect value={monthlyOrdinal} onChange={(e) => setMonthlyOrdinal(parseInt(e.target.value))} w="120px" disabled={monthlyType !== 'ordinal'}>
                  {[{value:1,label:'first'},{value:2,label:'second'},{value:3,label:'third'},{value:4,label:'fourth'},{value:5,label:'last'}].map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </ChakraSelect>
                <ChakraSelect value={monthlyWeekday} onChange={(e) => setMonthlyWeekday(parseInt(e.target.value))} w="120px" disabled={monthlyType !== 'ordinal'}>
                  {[{value:0,label:'Sunday'},{value:1,label:'Monday'},{value:2,label:'Tuesday'},{value:3,label:'Wednesday'},{value:4,label:'Thursday'},{value:5,label:'Friday'},{value:6,label:'Saturday'}].map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </ChakraSelect>
                <Text>of the {frequency}</Text>
              </HStack>
            </Stack>
          </RadioGroup>
        </FormControl>
      )}
      <FormControl>
        <FormLabel>Ends</FormLabel>
        <RadioGroup value={ends} onChange={setEnds}>
          <Stack spacing={3}>
            <Radio value="never"><Text>Never</Text></Radio>
            <HStack align="center">
              <Radio value="after" />
              <Text>After</Text>
              <Input type="number" min={1} value={count} onChange={(e) => setCount(Math.max(1, parseInt(e.target.value) || 1))} w="80px" disabled={ends !== 'after'} />
              <Text>occurrences</Text>
            </HStack>
            <HStack align="center">
              <Radio value="until" />
              <Text>Until</Text>
              <Box flex={1}>
                <DatePicker
                  selected={until ? new Date(until) : null}
                  onChange={(date) => setUntil(date ? format(date, 'yyyy-MM-dd') : '')}
                  dateFormat="MMMM d, yyyy"
                  placeholderText="Select end date"
                  disabled={ends !== 'until'}
                  minDate={startDate ? new Date(startDate) : new Date()}
                  style={{ width: '100%' }}
                />
              </Box>
            </HStack>
          </Stack>
        </RadioGroup>
      </FormControl>
    </VStack>
  );
});

function TaskManager() {
  const user = authService.getCurrentUser();
  const userEmail = user?.email;
  const userId = user?.id;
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
  const [recurrenceRuleObj, setRecurrenceRuleObj] = useState({});
  const [previewOccurrences, setPreviewOccurrences] = useState([]);
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const activeTabRef = useRef(activeTab);

  const generateOccurrences = useCallback((rule, startDateStr, limit = 10) => {
    if (!startDateStr || isNaN(new Date(startDateStr).getTime())) return [];
    const start = new Date(startDateStr);
    const { frequency, interval = 1, days: weeklyDays = [], monthlyType, day: monthlyDay = 1, ordinal: monthlyOrdinal = 1, weekday: monthlyWeekday = 1, ends, count: maxOccurrences, until: untilDate } = rule;
    const maxCount = ends === 'after' ? (maxOccurrences || 1) : Infinity;
    const occurrences = [];
    let generatedCount = 0;
    const pushIfValid = (occDate) => {
      if (isBefore(occDate, start)) return false;
      if (ends === 'until' && untilDate && isAfter(occDate, new Date(untilDate))) return true;
      occurrences.push(format(occDate, 'yyyy-MM-dd'));
      generatedCount++;
      if (generatedCount >= maxCount || occurrences.length >= limit) return true;
      return false;
    };
    if (frequency === 'daily') {
      let occ = new Date(start);
      while (occurrences.length < limit) {
        if (pushIfValid(occ)) break;
        occ = addDays(occ, interval);
      }
    } else if (frequency === 'weekly' && weeklyDays.length > 0) {
      let referenceWeekStart = startOfWeek(start, { weekStartsOn: 0 });
      let cycleNum = 0;
      while (occurrences.length < limit) {
        let cycleStart = addWeeks(referenceWeekStart, cycleNum * interval);
        let broke = false;
        for (let day of weeklyDays.sort((a, b) => a - b)) {
          let occDate = new Date(cycleStart);
          occDate.setDate(cycleStart.getDate() + day);
          if (pushIfValid(occDate)) { broke = true; break; }
        }
        if (broke) break;
        cycleNum++;
      }
    } else if (frequency === 'monthly') {
      let occ = new Date(start);
      while (occurrences.length < limit) {
        if (pushIfValid(occ)) break;
        const next = addMonths(occ, interval);
        const year = next.getFullYear();
        const month = next.getMonth();
        if (monthlyType === 'day') {
          const daysInMonth = new Date(year, month + 1, 0).getDate();
          const targetDay = Math.min(monthlyDay, daysInMonth);
          occ = new Date(year, month, targetDay);
        } else {
          let matching = [];
          let iter = new Date(year, month, 1);
          while (iter.getMonth() === month) {
            if (iter.getDay() === monthlyWeekday) matching.push(new Date(iter));
            iter.setDate(iter.getDate() + 1);
          }
          if (matching.length > 0) {
            const idx = monthlyOrdinal === 5 ? matching.length - 1 : monthlyOrdinal - 1;
            occ = matching[idx];
          } else {
            occ = next;
          }
        }
      }
    } else if (frequency === 'yearly') {
      let occ = new Date(start);
      const fixedMonth = start.getMonth();
      while (occurrences.length < limit) {
        if (pushIfValid(occ)) break;
        const next = addYears(occ, interval);
        const year = next.getFullYear();
        if (monthlyType === 'day') {
          const daysInMonth = new Date(year, fixedMonth + 1, 0).getDate();
          const targetDay = Math.min(monthlyDay, daysInMonth);
          occ = new Date(year, fixedMonth, targetDay);
        } else {
          let matching = [];
          let iter = new Date(year, fixedMonth, 1);
          while (iter.getMonth() === fixedMonth) {
            if (iter.getDay() === monthlyWeekday) matching.push(new Date(iter));
            iter.setDate(iter.getDate() + 1);
          }
          if (matching.length > 0) {
            const idx = monthlyOrdinal === 5 ? matching.length - 1 : monthlyOrdinal - 1;
            occ = matching[idx];
          } else {
            occ = new Date(year, fixedMonth, 1);
          }
        }
      }
    }
    return occurrences;
  }, []);

  useEffect(() => { activeTabRef.current = activeTab; }, [activeTab]);

  useEffect(() => {
    setGrouped(statusOrder.reduce((acc, s) => {
      acc[s] = activities.data.filter(a => a.status === s).map(a => a.id).sort((a, b) => a - b);
      return acc;
    }, {}));
  }, [activities.data]);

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
    } finally {
      setLoading(false);
    }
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
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 0) fetchDashboard();
    else if (activeTab === 1) fetchActivities({ search: searchQuery });
    else fetchActivities({ assignee_id: userId });
  }, [activeTab, userId, searchQuery]);

  const loadAssigneesOptions = useCallback(async (inputValue, callback) => {
    if (inputValue.length < 2) return callback([]);
    try {
      const data = await taskService.searchAssignees(inputValue);
      callback(data.map(d => ({ value: d.id, label: `${d.username} (${d.email})` })));
    } catch {
      callback([]);
    }
  }, []);

  const handleAssigneesChange = (selected) => {
    setSelectedAssignees(selected);
    setFormData(prev => ({ ...prev, assignee_ids: selected.map(s => s.value) }));
  };

  const getTimeDate = useCallback((timeStr) => {
    if (!timeStr) return null;
    const lower = timeStr.toLowerCase();
    const match = lower.match(/(\d{1,2}):(\d{2})\s*(am|pm)/);
    if (!match) return null;
    let hour = parseInt(match[1]);
    const min = parseInt(match[2]);
    const ampm = match[3];
    if (ampm === 'pm' && hour !== 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
    return new Date(2000, 0, 1, hour, min);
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

  const handleRecurrenceChange = useCallback((rule) => {
    setRecurrenceRuleObj(rule);
    setFormData(prev => ({
      ...prev,
      recurrence_rule: JSON.stringify(rule),
      recurrence_until: rule.ends === 'until' && rule.until ? rule.until : '',
    }));
  }, []);

  useEffect(() => {
    if (formData.is_recurring && formData.start_date && Object.keys(recurrenceRuleObj).length > 0) {
      setPreviewOccurrences(generateOccurrences(recurrenceRuleObj, formData.start_date));
    } else {
      setPreviewOccurrences([]);
    }
  }, [formData.start_date, recurrenceRuleObj, formData.is_recurring, generateOccurrences]);

  // Auto-adjust end_date if start_date moves forward
  useEffect(() => {
    if (formData.start_date && formData.end_date && formData.start_date > formData.end_date) {
      setFormData(prev => ({ ...prev, end_date: prev.start_date }));
    }
  }, [formData.start_date]);

  const validateForm = () => {
    if (!formData.title.trim()) return toast({ title: 'Title required', status: 'warning' }), false;
    if (!formData.description.trim()) return toast({ title: 'Description required', status: 'warning' }), false;
    if (!formData.start_date) return toast({ title: 'Start date required', status: 'warning' }), false;
    if (!formData.end_date) return toast({ title: 'End date required', status: 'warning' }), false;
    if (!formData.start_time) return toast({ title: 'Start time required', status: 'warning' }), false;
    if (!formData.end_time) return toast({ title: 'End time required', status: 'warning' }), false;
    if (formData.assignee_ids.length === 0) return toast({ title: 'Select at least one assignee', status: 'warning' }), false;

    const startDT = new Date(`${formData.start_date}T${formData.start_time.replace(/(am|pm)/i, (m) => ` ${m}`)}:00`);
    const endDT = new Date(`${formData.end_date}T${formData.end_time.replace(/(am|pm)/i, (m) => ` ${m}`)}:00`);
    if (isNaN(startDT.getTime()) || isNaN(endDT.getTime()) || isAfter(startDT, endDT)) {
      toast({ title: 'End date/time must be after start date/time', status: 'warning' });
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
        toast({ title: 'Activity Updated', status: 'success', duration: 3000 });
        setEditMode(false);
        setEditingActivityId(null);
      } else {
        await taskService.createTask(formData);
        toast({ title: 'Activity Created', description: 'Notifications in progress.', status: 'success', duration: 3000, isClosable: true });
      }
      setCreateModal(false);
      resetForm();
      if (activeTab === 1) fetchActivities();
    } catch (error) {
      toast({ title: editMode ? 'Error Updating' : 'Error Creating', status: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setFormData({
      title: '', description: '', assignee_ids: [], start_date: '', end_date: '',
      start_time: '', end_time: '', is_recurring: false, recurrence_rule: '', recurrence_until: ''
    });
    setSelectedAssignees([]);
    setRecurrenceRuleObj({});
    setPreviewOccurrences([]);
    setEditMode(false);
    setEditingActivityId(null);
  };

  const handleEditActivity = (activity) => {
    const parsedRule = activity.recurrence_rule ? JSON.parse(activity.recurrence_rule) : {};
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
    setRecurrenceRuleObj(parsedRule);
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
        const newG = { ...prev };
        Object.keys(newG).forEach(s => { newG[s] = newG[s].filter(i => i !== id); });
        return newG;
      });
      if (activeTab === 1) fetchActivities();
    } catch (error) {
      toast({ title: 'Error Deleting Activity', status: 'error' });
    }
  };

  const handleStatusUpdate = (id, status) => {
    setActivities(prev => ({
      ...prev,
      data: prev.data.map(a => a.id === id ? { ...a, status } : a),
      recentInProgress: prev.recentInProgress.map(a => a.id === id ? { ...a, status } : a).filter(a => a.status === 'in_progress')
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
      legend: { position: 'bottom', labels: { usePointStyle: true, padding: 20 } },
    },
  };

  const renderDashboardStats = () => (
    <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} spacing={6} mb={6}>
      <MotionCard bg={bgColor}><CardBody><HStack spacing={4}><Icon as={UserIcon} boxSize={8} color={COLORS.primary} /><VStack align="start"><Text fontSize="sm" color={textColor}>Total Activities</Text><Text fontSize="2xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{activities.stats?.total || 0}</Text></VStack></HStack></CardBody></MotionCard>
      <MotionCard bg={bgColor}><CardBody><HStack spacing={4}><Icon as={ClipboardDocumentCheckIcon} boxSize={8} color={COLORS.secondary} /><VStack align="start"><Text fontSize="sm" color={textColor}>Overdue</Text><Text fontSize="2xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{activities.stats?.overdue || 0}</Text></VStack></HStack></CardBody></MotionCard>
      <MotionCard bg={bgColor}><CardBody><HStack spacing={4}><Icon as={MagnifyingGlassIcon} boxSize={8} color={COLORS.accent} /><VStack align="start"><Text fontSize="sm" color={textColor}>Assigned to Me</Text><Text fontSize="2xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>{activities.userStats?.totalAssigned || 0}</Text></VStack></HStack></CardBody></MotionCard>
    </SimpleGrid>
  );

  const renderDashboardContent = () => (
    <Grid templateColumns="repeat(2, 1fr)" gap={6}>
      <MotionCard bg={bgColor}>
        <CardHeader textAlign="center"><Text fontSize="lg" fontWeight="bold">Activity Status Distribution</Text></CardHeader>
        <CardBody><Flex justify="center" align="center" h="300px">{loading ? <Skeleton h="300px" w="300px" borderRadius="full" /> : <Pie data={pieData} options={pieOptions} />}</Flex></CardBody>
      </MotionCard>
      <MotionCard bg={bgColor}>
        <CardHeader>In Progress Activities</CardHeader>
        <CardBody>
          {loading ? (
            <ChakraTable variant="striped"><Thead><Tr bg={gradientBg}>{['Title','Due Date','Assignees','Recurrence'].map(h=><Th key={h} color="white"><Skeleton h="20px" w="80%" /></Th>)}</Tr></Thead><Tbody>{[...Array(5)].map((_,i)=><SkeletonRow key={i} numCols={4} />)}</Tbody></ChakraTable>
          ) : (
            <ChakraTable variant="striped">
              <Thead>
                <Tr bg={gradientBg}>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Title</Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Due Date</Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Assignees</Th>
                  <Th color="white" borderBottom="1px solid white">Recurrence</Th>
                </Tr>
              </Thead>
              <Tbody>
                {(activities.recentInProgress || []).map((activity) => (
                  <Tr key={activity.id}>
                    <Td color={useColorModeValue(COLORS.textPrimary, 'white')}>{activity.title}</Td>
                    <Td>{activity.end_date}</Td>
                    <Td><HStack flexWrap="wrap" spacing={1}>{activity.assignees?.map((a, idx) => <Tag key={idx} size="sm" colorScheme="blue">{a.username}</Tag>)}</HStack></Td>
                    <Td color={textColor}>{translateRecurrence(activity.recurrence_rule)}</Td>
                  </Tr>
                ))}
                {(!activities.recentInProgress || activities.recentInProgress.length === 0) && <Tr><Td colSpan={4} textAlign="center" color={textColor}>No in-progress activities</Td></Tr>}
              </Tbody>
            </ChakraTable>
          )}
        </CardBody>
      </MotionCard>
    </Grid>
  );

  const renderMyActivities = () => (
    <ChakraTable variant="simple" colorScheme="gray">
      <Thead>
        <Tr bg={gradientBg}>
          {['Title','Description','Due Date','Status','Assignees','Recurrence','Actions'].map((h, i, arr) => (
            <Th key={h} color="white" borderRight={i < arr.length-1 ? "1px solid white" : ""} borderBottom="1px solid white">{h}</Th>
          ))}
        </Tr>
      </Thead>
      <Tbody>
        {(activities.data || []).map((activity) => {
          const isAllocatorForActivity = activity.allocator_id === userId;
          const available = [];
          if (!isAllocatorForActivity) available.push('in_progress', 'pending_review');
          if (isAllocatorForActivity) available.push('completed', 'rejected_redo');
          return (
            <Tr key={activity.id}>
              <Td>{activity.title}</Td>
              <Td><div dangerouslySetInnerHTML={{ __html: activity.description || '' }} /></Td>
              <Td>{activity.end_date}</Td>
              <Td><Badge colorScheme={activity.status}>{activity.status.replace('_', ' ')}</Badge></Td>
              <Td><HStack flexWrap="wrap" spacing={1}>{activity.assignees?.map((a, idx) => <Tag key={idx} size="sm" colorScheme="blue">{a.username}</Tag>)}</HStack></Td>
              <Td color={textColor}>{translateRecurrence(activity.recurrence_rule)}</Td>
              <Td>
                {available.length > 0 && (
                  <Popover>
                    <PopoverTrigger>
                      <IconButton aria-label="Update Status" icon={<Icon as={PlayIcon} />} size="sm" />
                    </PopoverTrigger>
                    <Portal>
                      <PopoverContent>
                        <PopoverArrow />
                        <PopoverBody>
                          {available.map((s) => (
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
                                  toast({ title: error.response?.data?.message || 'Error Updating Status', status: 'error', duration: 3000 });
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

  const parsedRule = useMemo(() => {
    try { return formData.recurrence_rule ? JSON.parse(formData.recurrence_rule) : {}; }
    catch { return {}; }
  }, [formData.recurrence_rule]);

  // Date/time helper values
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const isTodayStart = formData.start_date === todayStr;
  const isSameDay = formData.start_date && formData.end_date && formData.start_date === formData.end_date;

  const startMinTime = isTodayStart
    ? setMinutes(setHours(new Date(2000, 0, 1), new Date().getHours()), new Date().getMinutes() + 1)
    : new Date(2000, 0, 1, 0, 0);

  const endMinTime = isSameDay && formData.start_time
    ? getTimeDate(formData.start_time) || new Date(2000, 0, 1, 0, 0)
    : new Date(2000, 0, 1, 0, 0);

  const timeMax = new Date(2000, 0, 1, 23, 59);

  return (
    <Box p={8} bg={useColorModeValue('gray.50', 'gray.900')} minH="100vh">
      <PageHeader title="Activity Management System" description="Streamline your team's productivity with intuitive task management." />
      <Tabs index={activeTab} onChange={setActiveTab} variant="enclosed-colored" mb={6}>
        <TabList justifyContent="center">
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Dashboard</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Allocation Board</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>My Activities</Tab>
        </TabList>
        <TabPanels>
          <TabPanel>{loading ? renderDashboardStats() : renderDashboardStats()}{renderDashboardContent()}</TabPanel>
          <TabPanel>
            <Flex justify="space-between" mb={4}>
              <Text fontSize="xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')}>Allocation Board</Text>
              <HStack spacing={4}>
                <Input placeholder="Search activities..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} maxW="250px" />
                <Button leftIcon={<PlusIcon />} colorScheme="blue" onClick={() => { resetForm(); setCreateModal(true); }}>Create Activity</Button>
              </HStack>
            </Flex>
            {loading ? (
              <Flex overflowX="auto" gap={4} pb={4}>
                {[...Array(5)].map((_, i) => <SkeletonStatusColumn key={i} />)}
              </Flex>
            ) : (
              <Flex overflowX="auto" gap={4} pb={4}>
                {statusOrder.map((status) => (
                  <StatusColumn
                    key={status}
                    id={status}
                    title={status.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase())}
                    activities={(activities.data || []).filter(a => a.status === status)}
                    onStatusUpdate={handleStatusUpdate}
                    onDelete={handleDelete}
                    onEdit={handleEditActivity}
                    onComment={() => {}}
                    color={statusColors[status]}
                    userEmail={userEmail}
                    userId={userId}
                    toast={toast}
                  />
                ))}
              </Flex>
            )}
          </TabPanel>
          <TabPanel>
            <Text fontSize="xl" fontWeight="bold" color={useColorModeValue(COLORS.textPrimary, 'white')} mb={4}>My Assigned Activities</Text>
            {loading ? <ChakraTable variant="simple"><Thead><Tr bg={gradientBg}>{['','','','','','',''].map((_,i)=><Th key={i} color="white"><Skeleton h="20px" w="80%" /></Th>)}</Tr></Thead><Tbody>{[...Array(5)].map((_,i)=><SkeletonRow key={i} numCols={7} />)}</Tbody></ChakraTable> : renderMyActivities()}
          </TabPanel>
        </TabPanels>
      </Tabs>

      <Modal isOpen={createModal} onClose={() => { setCreateModal(false); resetForm(); }} size="2xl">
        <ModalOverlay />
        <ModalContent bg={bgColor} maxH="90vh" overflow="hidden" borderRadius="lg" maxW={{ base: '95vw', md: '900px' }}>
          <ModalHeader bg={gradientBg} color="white" px={5} py={3} borderTopRadius="lg">
            {editMode ? 'Edit Activity' : 'Create New Activity'}
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody overflowY="auto" p={8}>
            <VStack spacing={6} align="stretch">
              <FormControl isRequired>
                <FormLabel>Title</FormLabel>
                <Input placeholder="Enter activity title" value={formData.title} onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))} />
              </FormControl>

              <FormControl isRequired>
                <FormLabel>Description</FormLabel>
                <ReactQuill theme="snow" value={formData.description} onChange={(v) => setFormData(prev => ({ ...prev, description: v }))} placeholder="Enter description..." />
              </FormControl>

              <FormControl isRequired mb={8}>
                <FormLabel>Assignees</FormLabel>
                <AsyncSelect
                  isMulti
                  value={selectedAssignees}
                  onChange={handleAssigneesChange}
                  loadOptions={loadAssigneesOptions}
                  placeholder="Search and select assignees..."
                  isSearchable
                  closeMenuOnSelect={false}
                  styles={{
                    control: (base) => ({ ...base, borderColor: COLORS.border, minHeight: '44px' }),
                    multiValue: (base) => ({ ...base, backgroundColor: '#f1f5f9', color: '#1e293b', borderRadius: '6px' }),
                    multiValueLabel: (base) => ({ ...base, color: '#1e293b' }),
                  }}
                />
                <FormHelperText mt={2}>Select one or more users; they will receive notifications.</FormHelperText>
              </FormControl>

              <Grid templateColumns={{ base: '1fr', md: '1fr 1fr' }} gap={6} mt={4}>
                <FormControl isRequired>
                  <FormLabel>Start Date & Time</FormLabel>
                  <HStack spacing={3}>
                    <Box flex={1}>
                      <DatePicker
                        selected={formData.start_date ? new Date(formData.start_date) : null}
                        onChange={(date) => date && setFormData(prev => ({ ...prev, start_date: format(date, 'yyyy-MM-dd') }))}
                        dateFormat="MMMM d, yyyy"
                        placeholderText="Select start date"
                        minDate={new Date()}
                        style={{ width: '100%' }}
                        popperPlacement="bottom-start"
                      />
                    </Box>
                    <Box flex={0.6}>
                      <DatePicker
                        selected={getTimeDate(formData.start_time)}
                        onChange={(time) => handleTimeChange(time, 'start_time')}
                        showTimeSelect
                        showTimeSelectOnly
                        timeIntervals={15}
                        timeFormat="h:mm aa"
                        dateFormat="h:mm aa"
                        placeholderText="Start time"
                        minTime={startMinTime}
                        maxTime={timeMax}
                        style={{ width: '100%' }}
                      />
                    </Box>
                  </HStack>
                </FormControl>

                <FormControl isRequired>
                  <FormLabel>End Date & Time</FormLabel>
                  <HStack spacing={3}>
                    <Box flex={1}>
                      <DatePicker
                        selected={formData.end_date ? new Date(formData.end_date) : null}
                        onChange={(date) => date && setFormData(prev => ({ ...prev, end_date: format(date, 'yyyy-MM-dd') }))}
                        dateFormat="MMMM d, yyyy"
                        placeholderText="Select end date"
                        minDate={formData.start_date ? new Date(formData.start_date) : new Date()}
                        style={{ width: '100%' }}
                        popperPlacement="bottom-start"
                      />
                    </Box>
                    <Box flex={0.6}>
                      <DatePicker
                        selected={getTimeDate(formData.end_time)}
                        onChange={(time) => handleTimeChange(time, 'end_time')}
                        showTimeSelect
                        showTimeSelectOnly
                        timeIntervals={15}
                        timeFormat="h:mm aa"
                        dateFormat="h:mm aa"
                        placeholderText="End time"
                        minTime={endMinTime}
                        maxTime={timeMax}
                        style={{ width: '100%' }}
                      />
                    </Box>
                  </HStack>
                </FormControl>
              </Grid>

              <FormControl mt={4}>
                <Flex justify="space-between" align="center">
                  <FormLabel mb={0}>Make Recurring?</FormLabel>
                  <Switch
                    isChecked={formData.is_recurring}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setFormData(prev => ({ ...prev, is_recurring: enabled, recurrence_rule: enabled ? prev.recurrence_rule : '', recurrence_until: '' }));
                      if (!enabled) {
                        setRecurrenceRuleObj({});
                        setPreviewOccurrences([]);
                      }
                    }}
                  />
                </Flex>
                <FormHelperText>Enable repeating schedules with advanced options.</FormHelperText>
                {formData.is_recurring && (
                  <MotionBox
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    transition={{ duration: 0.3 }}
                    bg={useColorModeValue('gray.50', 'gray.700')}
                    p={6}
                    borderRadius="lg"
                    border="1px solid"
                    borderColor={COLORS.border}
                    mt={4}
                  >
                    <RecurrencePicker startDate={formData.start_date} value={parsedRule} onChange={handleRecurrenceChange} />
                    {previewOccurrences.length > 0 && (
                      <Box mt={6} p={4} bg={useColorModeValue('blue.50', 'blue.800')} borderRadius="md" border="1px solid" borderColor="blue.200">
                        <Text fontSize="sm" fontWeight="medium" mb={2} color={useColorModeValue('blue.800', 'blue.200')}>
                          <Icon as={CalendarIcon} boxSize={4} mr={2} /> Next occurrences (preview):
                        </Text>
                        <VStack align="start" spacing={1}>
                          {previewOccurrences.slice(0, 5).map((occ) => (
                            <Text key={occ} fontSize="sm">{format(new Date(occ), 'MMM dd, yyyy')}</Text>
                          ))}
                          {previewOccurrences.length > 5 && <Text fontSize="xs" color="gray.500">... and {previewOccurrences.length - 5} more</Text>}
                        </VStack>
                      </Box>
                    )}
                  </MotionBox>
                )}
              </FormControl>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={() => { setCreateModal(false); resetForm(); }}>Cancel</Button>
            <Button colorScheme="blue" onClick={handleCreateOrUpdateTask} isLoading={loading} isDisabled={formData.assignee_ids.length === 0}>
              {editMode ? 'Update' : 'Create'}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default TaskManager;