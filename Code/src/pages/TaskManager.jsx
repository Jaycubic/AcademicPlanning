// src/components/TaskManager.jsx (FULL CORRECTED CODE)
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { io } from "socket.io-client";
import { motion, AnimatePresence } from 'framer-motion';
import 'bootstrap/dist/css/bootstrap.min.css'; // Import Bootstrap CSS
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
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  Portal,
  Skeleton,
  Tag,
  TagLabel,
  Switch,
  FormHelperText,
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
import '../styles/rrule-overrides.css';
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
const RRuleIframe = ({ value, onChange }) => {
  const iframeRef = useRef(null);
  useEffect(() => {
    const iframe = iframeRef.current;
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.postMessage({ type: 'init', value }, '*');
    }
  }, [value]);
  useEffect(() => {
    const handleMessage = (event) => {
      if (event.data.type === 'rrule-change') {
        onChange(event.data.value);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onChange]);
  const srcdoc = `
<!DOCTYPE html>
<html>
<head>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css" rel="stylesheet">
  <script src="https://cdn.jsdelivr.net/npm/rrule@2.6.6/dist/rrule.min.js"></script>
</head>
<body>
  <div class="container-fluid p-2">
    <div class="row mb-2">
      <div class="col-12">
        <label class="form-label">Frequency</label>
        <select id="freq" class="form-select form-select-sm">
          <option value="DAILY">Daily</option>
          <option value="WEEKLY">Weekly</option>
          <option value="MONTHLY">Monthly</option>
          <option value="YEARLY">Yearly</option>
        </select>
      </div>
    </div>
    <div class="row mb-2">
      <div class="col-12">
        <label class="form-label">Interval</label>
        <input type="number" id="interval" class="form-control form-control-sm" value="1" min="1">
      </div>
    </div>
    <div id="weeklyDiv" class="row mb-2" style="display:none;">
      <div class="col-12">
        <label class="form-label">On days of the week</label>
        <div class="row">
          <div class="col-auto"><input type="checkbox" id="mo" class="form-check-input"> Mon</div>
          <div class="col-auto"><input type="checkbox" id="tu" class="form-check-input"> Tue</div>
          <div class="col-auto"><input type="checkbox" id="we" class="form-check-input"> Wed</div>
          <div class="col-auto"><input type="checkbox" id="th" class="form-check-input"> Thu</div>
          <div class="col-auto"><input type="checkbox" id="fr" class="form-check-input"> Fri</div>
          <div class="col-auto"><input type="checkbox" id="sa" class="form-check-input"> Sat</div>
          <div class="col-auto"><input type="checkbox" id="su" class="form-check-input"> Sun</div>
        </div>
      </div>
    </div>
    <div class="row mb-2">
      <div class="col-12">
        <label class="form-label">Ends</label>
        <select id="end" class="form-select form-select-sm">
          <option value="never">Never</option>
          <option value="until">On date</option>
          <option value="count">After</option>
        </select>
      </div>
    </div>
    <div id="untilDiv" class="row mb-2" style="display:none;">
      <div class="col-12">
        <label class="form-label">End date</label>
        <input type="date" id="until" class="form-control form-control-sm">
      </div>
    </div>
    <div id="countDiv" class="row mb-2" style="display:none;">
      <div class="col-12">
        <label class="form-label">Occurrences</label>
        <input type="number" id="count" class="form-control form-control-sm" value="1" min="1">
      </div>
    </div>
  </div>
  <script>
    const freqMap = { 'DAILY': RRule.DAILY, 'WEEKLY': RRule.WEEKLY, 'MONTHLY': RRule.MONTHLY, 'YEARLY': RRule.YEARLY };
    const dayMap = { 'mo': 'MO', 'tu': 'TU', 'we': 'WE', 'th': 'TH', 'fr': 'FR', 'sa': 'SA', 'su': 'SU' };
    function generateRRule() {
      const freqStr = document.getElementById('freq').value;
      const freq = freqMap[freqStr];
      const interval = parseInt(document.getElementById('interval').value);
      const end = document.getElementById('end').value;
      let options = { freq, interval };
      if (freqStr === 'WEEKLY') {
        const byday = [];
        for (let day in dayMap) {
          if (document.getElementById(day).checked) {
            byday.push(RRule[dayMap[day]]);
          }
        }
        if (byday.length) options.byweekday = byday;
      }
      if (end === 'until') {
        const untilStr = document.getElementById('until').value;
        if (untilStr) {
          const untilDate = new Date(untilStr + 'T00:00:00');
          options.until = untilDate;
        }
      } else if (end === 'count') {
        options.count = parseInt(document.getElementById('count').value);
      }
      const rule = new RRule(options);
      return rule.toString();
    }
    function updateForm(rruleStr) {
      if (rruleStr) {
        try {
          const rule = RRule.parseString(rruleStr);
          const options = rule.options;
          document.getElementById('freq').value = Object.keys(freqMap).find(key => freqMap[key] === options.freq) || 'DAILY';
          document.getElementById('interval').value = options.interval || 1;
          if (options.byweekday) {
            document.getElementById('weeklyDiv').style.display = 'block';
            options.byweekday.forEach(day => {
              const dayStr = day.toString();
              const key = Object.keys(dayMap).find(k => dayMap[k] === dayStr);
              if (key) document.getElementById(key).checked = true;
            });
          }
          const end = options.until ? 'until' : (options.count ? 'count' : 'never');
          document.getElementById('end').value = end;
          if (end === 'until' && options.until) {
            document.getElementById('untilDiv').style.display = 'block';
            document.getElementById('until').value = options.until.toISOString().split('T')[0];
          } else if (end === 'count' && options.count) {
            document.getElementById('countDiv').style.display = 'block';
            document.getElementById('count').value = options.count;
          }
        } catch (e) {
          console.error(e);
        }
      }
    }
    window.addEventListener('message', (event) => {
      if (event.data.type === 'init') {
        updateForm(event.data.value);
      }
    });
    const inputs = document.querySelectorAll('select, input[type="checkbox"], input[type="number"], input[type="date"]');
    inputs.forEach(input => {
      input.addEventListener('change', () => {
        const rrule = generateRRule();
        window.parent.postMessage({ type: 'rrule-change', value: rrule }, '*');
      });
    });
    document.getElementById('freq').addEventListener('change', (e) => {
      document.getElementById('weeklyDiv').style.display = e.target.value === 'WEEKLY' ? 'block' : 'none';
    });
    document.getElementById('end').addEventListener('change', (e) => {
      document.getElementById('untilDiv').style.display = e.target.value === 'until' ? 'block' : 'none';
      document.getElementById('countDiv').style.display = e.target.value === 'count' ? 'block' : 'none';
    });
  </script>
</body>
</html>
  `;
  return (
    <iframe
      ref={iframeRef}
      srcDoc={srcdoc}
      style={{ width: '100%', height: '300px', border: 'none', borderRadius: '0.375rem' }}
    />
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
  const [rrule, setRrule] = useState('');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const activeTabRef = useRef();
  const rruleConfig = useMemo(() => ({
    hideStart: true,
    hideEnd: false,
    hideError: true,
    end: ['Never', 'On date', 'After'],
    frequency: ['Yearly', 'Monthly', 'Weekly', 'Daily'],
    weekStartsOnSunday: false,
  }), []);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  useEffect(() => {
    setGrouped(statusOrder.reduce((acc, s) => {
      acc[s] = activities.data.filter(a => a.status === s).map(a => a.id).sort((a, b) => (a - b));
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
  const handleRruleChange = useCallback((rruleStr) => {
    setRrule(rruleStr);
    let finalRule = rruleStr;
    if (formData.start_date && rruleStr) {
      const formatDateForRrule = (dateStr) => {
        const date = new Date(dateStr + 'T00:00:00');
        const year = date.getUTCFullYear();
        const month = String(date.getUTCMonth() + 1).padStart(2, '0');
        const day = String(date.getUTCDate()).padStart(2, '0');
        return `${year}${month}${day}T000000Z`;
      };
      const dtstartStr = formatDateForRrule(formData.start_date);
      const dtstartRegex = /DTSTART:?[^;\s]+/i;
      if (dtstartRegex.test(rruleStr)) {
        finalRule = rruleStr.replace(dtstartRegex, `DTSTART:${dtstartStr}`);
      } else {
        finalRule = `DTSTART:${dtstartStr} ${rruleStr}`;
      }
    }
    let until = '';
    if (finalRule) {
      const untilMatch = finalRule.match(/UNTIL=([^;]+)/i);
      if (untilMatch) {
        let untilStr = untilMatch[1].replace('Z', '');
        if (untilStr.length >= 8) {
          untilStr = untilStr.substring(0, 8);
          until = untilStr.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3');
        }
      }
    }
    setFormData(prev => ({
      ...prev,
      recurrence_rule: finalRule,
      recurrence_until: until,
    }));
  }, [formData.start_date]);
  useEffect(() => {
    if (formData.is_recurring && formData.start_date && rrule) {
      handleRruleChange(rrule);
    }
  }, [formData.start_date, formData.is_recurring, rrule, handleRruleChange]);
  const handleCreateTask = async (e) => {
    e.preventDefault();
    if (formData.assignee_ids.length === 0) {
      toast({ title: 'Please select at least one assignee', status: 'warning' });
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
        start_time: '', end_time: '', is_recurring: false, recurrence_rule: '', recurrence_until: ''
      });
      setSelectedAssignees([]);
      setRrule('');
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
          <TabPanel>
            {loading ? renderDashboardStats() : renderDashboardStats()}
            {renderDashboardContent()}
          </TabPanel>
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
              <FormControl mb={3}>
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
              <FormControl mb={4}>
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
                <FormControl>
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
                <FormControl>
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
                      if (!isEnabled) {
                        setRrule('');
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
                    p={3}
                    borderRadius="lg"
                    border="1px solid"
                    borderColor={COLORS.border}
                    mt={2}
                    boxShadow="sm"
                  >
                    <RRuleIframe value={rrule} onChange={handleRruleChange} />
                    <HStack spacing={1.5} justify="space-between" flexWrap="wrap" mt={2}>
                      {formData.recurrence_rule && (
                        <FormHelperText color={COLORS.primary} fontWeight="medium" fontSize="2xs" m={0} w="full" md={{ w: 'auto' }}>
                          <Icon as={CheckIcon} boxSize={1.5} mr={1} color={COLORS.primary} />
                          <Badge colorScheme="blue" variant="solid" ml={1} fontSize="2xs" maxW="180px" overflow="hidden" textOverflow="ellipsis">{formData.recurrence_rule}</Badge>
                        </FormHelperText>
                      )}
                      {formData.recurrence_until && (
                        <FormHelperText color={COLORS.warning} fontWeight="medium" fontSize="2xs" m={0} w="full" md={{ w: 'auto' }}>
                          <Icon as={CalendarIcon} boxSize={1.5} mr={1} color={COLORS.warning} />
                          <Badge colorScheme="orange" variant="solid" ml={1} fontSize="2xs">{formData.recurrence_until}</Badge>
                        </FormHelperText>
                      )}
                    </HStack>
                  </MotionBox>
                )}
              </FormControl>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={() => setCreateModal(false)}>
              Cancel
            </Button>
            <Button colorScheme="blue" onClick={handleCreateTask} isDisabled={formData.assignee_ids.length === 0 || loading}>
              {loading ? 'Creating...' : 'Create'}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}
export default TaskManager;