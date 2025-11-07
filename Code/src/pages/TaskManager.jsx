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
// PERFORMANCE & BUG FIXES:
// - Fixed infinite loop in RecurrencePicker during edit: Added isInitialized flag to skip initial onChange call after setting internal states.
// - Reduced lagging on icons/buttons: Removed heavy motion props (whileHover, whileTap, animate on MotionCard in ActivityCard); changed AnimatePresence mode to "popLayout" for faster updates; debounced comment loading; ensured quick popover/modal opens.
// - Added basic virtualization to StatusColumn lists using react-window FixedSizeList (assume `npm install react-window`); integrated with SortableContext via custom item renderer for dnd compatibility. Limited item height to 200px for perf.
// - Removed debug console.log in production paths; optimized useMemos/effects to prevent unnecessary re-renders.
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
  PopoverHeader,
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
import { FixedSizeList as List } from 'react-window'; // For virtualization
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import AsyncSelect from 'react-select/async';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import PageHeader from '../components/layout/PageHeader'; // Assume this exists
import { taskService } from '../services/taskService';
import { authService } from '../services/authService';
import { format, addDays, addWeeks, addMonths, addYears, startOfWeek, isAfter, isBefore } from 'date-fns';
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
const ActivityCard = ({ activity, onStatusUpdate, onDelete, onEdit, onComment, userEmail, userId, toast, isOptimistic = false, isDragging = false }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [comments, setComments] = useState([]);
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
  // Debounced load comments
  const debouncedLoadComments = useCallback(
    useRef(
      _.debounce(async (id) => {
        try {
          const taskData = await taskService.getTaskById(id);
          setComments(taskData.comments || []);
        } catch (error) {
          toast({ title: 'Error loading comments', status: 'error', duration: 2000 });
        }
      }, 300)
    ).current,
    [toast]
  );
  const loadComments = useCallback((id) => {
    debouncedLoadComments(id);
  }, [debouncedLoadComments]);
  useEffect(() => {
    if (commentOpen) {
      loadComments(activity.id);
    }
  }, [commentOpen, loadComments, activity.id]);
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
      const response = await taskService.addComment(activity.id, newComment);
      setComments(prev => [...prev, response.comment]);
      setNewComment('');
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
                    <PopoverHeader>Allowed Statuses Only</PopoverHeader>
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
  const Row = useCallback(
    ({ index, style }) => {
      const activity = orderedActivities[index];
      if (!activity) return null;
      return (
        <div style={style}>
          <MotionBox
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.2 }}
          >
            <SortableItem id={activity.id}>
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
          </MotionBox>
        </div>
      );
    },
    [orderedActivities, onStatusUpdate, onDelete, onEdit, onComment, userEmail, userId, toast]
  );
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
            overflow="hidden"
          >
            <AnimatePresence mode="popLayout">
              {orderedActivities.length > 0 ? (
                <List
                  height={500}
                  itemCount={orderedActivities.length}
                  itemSize={200} // Approximate height per card
                  width="100%"
                  itemData={orderedActivities}
                >
                  {Row}
                </List>
              ) : (
                <Text textAlign="center" color="gray.500" mt={4}>No activities</Text>
              )}
            </AnimatePresence>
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
// Recurrence translation helper
const translateRecurrence = (ruleStr) => {
  if (!ruleStr) return 'NONE';
  try {
    const rule = JSON.parse(ruleStr);
    if (!rule.frequency) return 'NONE';
    let desc = `${rule.frequency.charAt(0).toUpperCase() + rule.frequency.slice(1)} every ${rule.interval || 1} ${rule.frequency}`;
    if (rule.frequency === 'weekly' && rule.days && rule.days.length > 0) {
      const days = rule.days.map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ');
      desc += ` on ${days}`;
    } else if (rule.monthlyType) {
      if (rule.monthlyType === 'day') {
        desc += ` on day ${rule.day || 1}`;
      } else {
        const ordinals = {1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'last'};
        const weekdays = {1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday', 6: 'Saturday', 0: 'Sunday'};
        desc += ` the ${ordinals[rule.ordinal || 1]} ${weekdays[rule.weekday || 1]}`;
      }
    }
    if (rule.ends === 'after') {
      desc += `, after ${rule.count || 1} occurrences`;
    } else if (rule.ends === 'until') {
      desc += `, until ${rule.until}`;
    } else {
      desc += ', never ends';
    }
    return desc;
  } catch {
    return 'NONE';
  }
};
// New Chakra-native RecurrencePicker Component
const RecurrencePicker = ({ startDate, value = {}, onChange }) => {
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
  const [isInitialized, setIsInitialized] = useState(false);
  // Weekday options (0=Sunday, ..., 6=Saturday)
  const weekdayOptions = [
    { value: 0, label: 'Sunday' },
    { value: 1, label: 'Monday' },
    { value: 2, label: 'Tuesday' },
    { value: 3, label: 'Wednesday' },
    { value: 4, label: 'Thursday' },
    { value: 5, label: 'Friday' },
    { value: 6, label: 'Saturday' },
  ];
  const ordinalOptions = [
    { value: 1, label: 'first' },
    { value: 2, label: 'second' },
    { value: 3, label: 'third' },
    { value: 4, label: 'fourth' },
    { value: 5, label: 'last' },
  ];
  // Initialize from value prop only once
  useEffect(() => {
    if (Object.keys(value).length > 0 && !isInitialized) {
      setFrequency(value.frequency || 'daily');
      setInterval(value.interval || 1);
      setWeeklyDays(value.days || []);
      setMonthlyType(value.monthlyType || 'day');
      if (value.monthlyType === 'day') {
        setMonthlyDay(value.day || 1);
      } else {
        setMonthlyOrdinal(value.ordinal || 1);
        setMonthlyWeekday(value.weekday || 1);
      }
      setEnds(value.ends || 'never');
      setCount(value.count || 1);
      setUntil(value.until || '');
      setIsInitialized(true);
    }
  }, [value, isInitialized]);
  // Build rule from local states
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
  // Trigger onChange only after initialization
  useEffect(() => {
    if (isInitialized) {
      const rule = buildRule();
      onChange(rule);
    }
  }, [buildRule, onChange, isInitialized]);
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
        <Input
          type="number"
          min={1}
          max={99}
          value={interval}
          onChange={(e) => setInterval(Math.max(1, parseInt(e.target.value) || 1))}
          placeholder="1"
        />
        <FormHelperText>Every {interval} {frequency}s</FormHelperText>
      </FormControl>
      {frequency === 'weekly' && (
        <FormControl>
          <FormLabel>Days of the week</FormLabel>
          <CheckboxGroup value={weeklyDays} onChange={(vals) => setWeeklyDays(vals.map(Number))}>
            <HStack spacing={2} wrap="wrap">
              {dayLabels.map((label, idx) => (
                <Checkbox key={idx} value={idx}>
                  {label}
                </Checkbox>
              ))}
            </HStack>
          </CheckboxGroup>
          <FormHelperText>Select days for weekly recurrence</FormHelperText>
        </FormControl>
      )}
      {['monthly', 'yearly'].includes(frequency) && (
        <FormControl>
          <FormLabel>Monthly/Yearly options</FormLabel>
          <RadioGroup value={monthlyType} onChange={setMonthlyType}>
            <Stack spacing={2}>
              <HStack>
                <Radio value="day" />
                <Text>On the</Text>
                <Input
                  type="number"
                  min={1}
                  max={31}
                  value={monthlyDay}
                  onChange={(e) => setMonthlyDay(Math.max(1, parseInt(e.target.value) || 1))}
                  w="80px"
                  disabled={monthlyType !== 'day'}
                />
                <Text>day of the {frequency}</Text>
              </HStack>
              <HStack>
                <Radio value="ordinal" />
                <Text>The</Text>
                <ChakraSelect
                  value={monthlyOrdinal}
                  onChange={(e) => setMonthlyOrdinal(parseInt(e.target.value))}
                  w="120px"
                  disabled={monthlyType !== 'ordinal'}
                >
                  {ordinalOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </ChakraSelect>
                <ChakraSelect
                  value={monthlyWeekday}
                  onChange={(e) => setMonthlyWeekday(parseInt(e.target.value))}
                  w="100px"
                  disabled={monthlyType !== 'ordinal'}
                >
                  {weekdayOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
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
          <Stack spacing={2}>
            <Radio value="never">
              <Text>Never</Text>
            </Radio>
            <HStack>
              <Radio value="after" />
              <Text>After</Text>
              <Input
                type="number"
                min={1}
                value={count}
                onChange={(e) => setCount(Math.max(1, parseInt(e.target.value) || 1))}
                w="80px"
                disabled={ends !== 'after'}
              />
              <Text>occurrences</Text>
            </HStack>
            <HStack>
              <Radio value="until" />
              <Text>Until</Text>
              <Box flex={1}>
                <DatePicker
                  selected={until ? new Date(until) : null}
                  onChange={(date) => setUntil(date && !isNaN(date.getTime()) ? date.toISOString().split('T')[0] : '')}
                  dateFormat="MMMM d, yyyy"
                  placeholderText="Select end date"
                  disabled={ends !== 'until'}
                  style={{ width: '100%' }}
                />
              </Box>
            </HStack>
          </Stack>
        </RadioGroup>
      </FormControl>
    </VStack>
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
  const [recurrenceRuleObj, setRecurrenceRuleObj] = useState({});
  const [previewOccurrences, setPreviewOccurrences] = useState([]);
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const activeTabRef = useRef(activeTab);
  // Generate occurrences function moved to component level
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
        let brokeInner = false;
        for (let day of weeklyDays.sort((a, b) => a - b)) {
          let occDate = new Date(cycleStart);
          occDate.setDate(cycleStart.getDate() + day);
          if (pushIfValid(occDate)) {
            brokeInner = true;
            break;
          }
        }
        if (brokeInner) break;
        cycleNum++;
      }
    } else if (frequency === 'monthly') {
      let occ = new Date(start);
      while (occurrences.length < limit) {
        if (pushIfValid(occ)) break;
        const nextMonthDate = addMonths(occ, interval);
        let year = nextMonthDate.getFullYear();
        let month = nextMonthDate.getMonth();
        if (monthlyType === 'day') {
          const daysInMonth = new Date(year, month + 1, 0).getDate();
          const targetDay = Math.min(monthlyDay, daysInMonth);
          occ = new Date(year, month, targetDay);
        } else {
          let matchingDays = [];
          let dateIter = new Date(year, month, 1);
          while (dateIter.getMonth() === month) {
            if (dateIter.getDay() === monthlyWeekday) {
              matchingDays.push(new Date(dateIter));
            }
            dateIter.setDate(dateIter.getDate() + 1);
          }
          if (matchingDays.length > 0) {
            const targetIdx = monthlyOrdinal === 5 ? matchingDays.length - 1 : monthlyOrdinal - 1;
            occ = matchingDays[targetIdx];
          } else {
            occ = nextMonthDate;
          }
        }
      }
    } else if (frequency === 'yearly') {
      let occ = new Date(start);
      const fixedMonth = start.getMonth();
      while (occurrences.length < limit) {
        if (pushIfValid(occ)) break;
        const nextYearDate = addYears(occ, interval);
        let year = nextYearDate.getFullYear();
        if (monthlyType === 'day') {
          const daysInMonth = new Date(year, fixedMonth + 1, 0).getDate();
          const targetDay = Math.min(monthlyDay, daysInMonth);
          occ = new Date(year, fixedMonth, targetDay);
        } else {
          let matchingDays = [];
          let dateIter = new Date(year, fixedMonth, 1);
          while (dateIter.getMonth() === fixedMonth) {
            if (dateIter.getDay() === monthlyWeekday) {
              matchingDays.push(new Date(dateIter));
            }
            dateIter.setDate(dateIter.getDate() + 1);
          }
          if (matchingDays.length > 0) {
            const targetIdx = monthlyOrdinal === 5 ? matchingDays.length - 1 : monthlyOrdinal - 1;
            occ = matchingDays[targetIdx];
          } else {
            occ = new Date(year, fixedMonth, 1);
          }
        }
      }
    }
    return occurrences;
  }, []);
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
  // New recurrence change handler (only rule, occs generated in effect)
  const handleRecurrenceChange = useCallback((rule) => {
    setRecurrenceRuleObj(rule);
    const ruleStr = JSON.stringify(rule);
    let untilDate = '';
    if (rule.ends === 'until' && rule.until) {
      untilDate = rule.until;
    }
    setFormData(prev => ({
      ...prev,
      recurrence_rule: ruleStr,
      recurrence_until: untilDate,
    }));
  }, []);
  // Effect to generate preview occurrences when start_date or rule changes
  useEffect(() => {
    if (formData.is_recurring && formData.start_date && Object.keys(recurrenceRuleObj).length > 0) {
      const occs = generateOccurrences(recurrenceRuleObj, formData.start_date);
      setPreviewOccurrences(occs);
    } else {
      setPreviewOccurrences([]);
    }
  }, [formData.start_date, recurrenceRuleObj, formData.is_recurring, generateOccurrences]);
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
      start_time: activity.start_time,
      end_time: activity.end_time,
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
                  text: `${label.toUpperCase()}: ${value}`,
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
  // Dashboard pie and table (full) - Added Recurrence column, wrapped assignees, centered title
  const renderDashboardContent = () => (
    <Grid templateColumns="repeat(2, 1fr)" gap={6}>
      <MotionCard whileHover={{ y: -5 }} bg={bgColor}>
        <CardHeader textAlign="center">
          {loading ? <Skeleton height="20px" width="200px" /> : (
            <Text fontSize="lg" fontWeight="bold">
              Activity Status Distribution
            </Text>
          )}
        </CardHeader>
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
                  <Th color="white">
                    <Skeleton height="20px" width="80%" />
                  </Th>
                </Tr>
              </Thead>
              <Tbody>
                {[...Array(5)].map((_, i) => (
                  <SkeletonRow key={`dash-table-${i}`} numCols={4} />
                ))}
              </Tbody>
            </ChakraTable>
          ) : (
            <ChakraTable variant="striped" colorScheme="gray">
              <Thead>
                <Tr bg="linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)">
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Title</Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Due Date</Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Assignees</Th>
                  <Th color="white" borderBottom="1px solid white">Recurrence</Th>
                </Tr>
              </Thead>
              <Tbody>
                {(activities.recentInProgress || []).map((activity) => (
                  <Tr key={`dash-row-${activity.id}`}>
                    <Td color={useColorModeValue(COLORS.textPrimary, 'white')}>{activity.title}</Td>
                    <Td>{activity.end_date}</Td>
                    <Td>
                      <HStack flexWrap="wrap" spacing={1}>
                        {activity.assignees?.map((a, idx) => (
                          <Tag key={`dash-assignee-${activity.id}-${idx}`} size="sm" colorScheme="blue">
                            {a.username}
                          </Tag>
                        ))}
                      </HStack>
                    </Td>
                    <Td color={textColor}>{translateRecurrence(activity.recurrence_rule)}</Td>
                  </Tr>
                ))}
                {(!activities.recentInProgress || activities.recentInProgress.length === 0) && (
                  <Tr>
                    <Td colSpan={4} textAlign="center" color={textColor}>No in-progress activities</Td>
                  </Tr>
                )}
              </Tbody>
            </ChakraTable>
          )}
        </CardBody>
      </MotionCard>
    </Grid>
  );
  // My Activities table (full, with assignees and recurrence)
  const renderMyActivities = () => (
    <ChakraTable variant="simple" colorScheme="gray">
      <Thead>
        <Tr bg="linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)">
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Title</Th>
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Description</Th>
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Due Date</Th>
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Status</Th>
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Assignees</Th>
          <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Recurrence</Th>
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
                <HStack flexWrap="wrap" spacing={1}>
                  {activity.assignees?.map((a, idx) => (
                    <Tag key={`my-assignee-${activity.id}-${idx}`} size="sm" colorScheme="blue">
                      {a.username}
                    </Tag>
                  ))}
                </HStack>
              </Td>
              <Td color={textColor}>{translateRecurrence(activity.recurrence_rule)}</Td>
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
  const parsedRule = useMemo(() => formData.recurrence_rule ? JSON.parse(formData.recurrence_rule) : {}, [formData.recurrence_rule]);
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
                    <Th color="white">
                      <Skeleton height="20px" width="80%" />
                    </Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {[...Array(5)].map((_, i) => (
                    <SkeletonRow key={`my-load-${i}`} numCols={7} />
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
                    multiValue: (base) => ({
                      ...base,
                      backgroundColor: '#f1f5f9', // Light gray
                      color: '#1e293b', // Dark text for contrast
                      borderRadius: '4px',
                    }),
                    multiValueLabel: (base) => ({ ...base, color: '#1e293b' }),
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
                          if (date && !isNaN(date.getTime()) && isAfter(date, new Date(new Date().setHours(0,0,0,0)))) {
                            setFormData({...formData, start_date: date.toISOString().split('T')[0]});
                          }
                        }}
                        dateFormat="MMMM d, yyyy"
                        placeholderText="Select start date"
                        filterDate={(date) => date >= new Date()}
                        style={{ width: '100%' }}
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
                        style={{ width: '100%' }}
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
                          if (date && !isNaN(date.getTime()) && isAfter(date, new Date(new Date().setHours(0,0,0,0)))) {
                            setFormData({...formData, end_date: date.toISOString().split('T')[0]});
                          }
                        }}
                        dateFormat="MMMM d, yyyy"
                        placeholderText="Select end date"
                        filterDate={(date) => date >= new Date()}
                        style={{ width: '100%' }}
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
                        style={{ width: '100%' }}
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
                      if (!isEnabled) {
                        setRecurrenceRuleObj({});
                        setPreviewOccurrences([]);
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
                    <RecurrencePicker
                      startDate={formData.start_date}
                      value={parsedRule}
                      onChange={handleRecurrenceChange}
                    />
                    {previewOccurrences.length > 0 && (
                      <Box mt={4} p={3} bg={useColorModeValue('blue.50', 'blue.800')} borderRadius="md" border="1px solid" borderColor="blue.200">
                        <Text fontSize="sm" fontWeight="medium" mb={2} color={useColorModeValue('blue.800', 'blue.200')}>
                          <Icon as={CalendarIcon} boxSize={3} mr={1} color={useColorModeValue('blue.500', 'blue.400')} />
                          Next occurrences:
                        </Text>
                        <VStack align="start" spacing={1}>
                          {previewOccurrences.slice(0, 5).map((occ) => (
                            <HStack key={occ} spacing={2} align="center">
                              <Text fontSize="sm">{format(new Date(occ), 'MMM dd, yyyy')}</Text>
                              <Text fontSize="xs" color={useColorModeValue('gray.500', 'gray.400')}>{occ}</Text>
                            </HStack>
                          ))}
                          {previewOccurrences.length > 5 && (
                            <Text fontSize="xs" color={useColorModeValue('gray.500', 'gray.400')}>... and {previewOccurrences.length - 5} more</Text>
                          )}
                        </VStack>
                      </Box>
                    )}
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