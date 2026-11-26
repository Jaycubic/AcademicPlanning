import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Card,
  Flex,
  FormControl,
  FormLabel,
  HStack,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Radio,
  RadioGroup,
  Stack,
  Text,
  useColorModeValue,
  useDisclosure,
  useToast,
} from '@chakra-ui/react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import { PlusIcon, SparklesIcon, SunIcon } from '@heroicons/react/24/outline';
import { authService } from '../../../services/authService';
import { calendarService } from '../services/calendarService';

function toISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftISODate(dateISO, offset) {
  const [year, month, day] = dateISO.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + offset));
  return date.toISOString().slice(0, 10);
}

const EventModal = ({ isOpen, onClose, initialData, onSave, onDelete }) => {
  const [formData, setFormData] = useState({
    type: 'event',
    title: '',
    start_date: '',
    end_date: '',
    id: null,
    originalId: null,
  });
  const isEditing = Boolean(formData.id);

  useEffect(() => {
    if (!initialData) return;
    setFormData({
      type: initialData.type || 'event',
      title: initialData.title || '',
      start_date: initialData.start_date || '',
      end_date: initialData.end_date || initialData.start_date || '',
      id: initialData.id || null,
      originalId: initialData.originalId || null,
    });
  }, [initialData]);

  const handleSubmit = (event) => {
    event.preventDefault();
    onSave({
      type: formData.type,
      title: formData.title.trim(),
      start_date: formData.start_date,
      end_date: formData.end_date,
    }, formData.id, formData.originalId);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered>
      <ModalOverlay />
      <ModalContent as="form" onSubmit={handleSubmit}>
        <ModalHeader>{isEditing ? 'Edit Calendar Entry' : 'Add Calendar Entry'}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <Stack spacing={4}>
            {!isEditing && (
              <FormControl isRequired>
                <FormLabel>Type</FormLabel>
                <RadioGroup
                  value={formData.type}
                  onChange={(type) => setFormData(current => ({ ...current, type }))}
                >
                  <Stack direction="row" spacing={5}>
                    <Radio value="event">Event</Radio>
                    <Radio value="holiday">Holiday</Radio>
                  </Stack>
                </RadioGroup>
              </FormControl>
            )}
            <FormControl isRequired>
              <FormLabel>{formData.type === 'holiday' ? 'Holiday Name' : 'Event Name'}</FormLabel>
              <Input
                value={formData.title}
                onChange={event => setFormData(current => ({ ...current, title: event.target.value }))}
                maxLength={255}
                required
              />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>Start Date</FormLabel>
              <Input
                type="date"
                value={formData.start_date}
                onChange={event => setFormData(current => ({
                  ...current,
                  start_date: event.target.value,
                  end_date: current.end_date && current.end_date < event.target.value
                    ? event.target.value
                    : current.end_date,
                }))}
                required
              />
            </FormControl>
            <FormControl isRequired>
              <FormLabel>End Date</FormLabel>
              <Input
                type="date"
                value={formData.end_date}
                min={formData.start_date || undefined}
                onChange={event => setFormData(current => ({ ...current, end_date: event.target.value }))}
                required
              />
            </FormControl>
          </Stack>
        </ModalBody>
        <ModalFooter gap={3}>
          {isEditing && (
            <Button
              colorScheme="red"
              mr="auto"
              type="button"
              onClick={() => onDelete(formData.originalId, formData.type)}
            >
              Delete
            </Button>
          )}
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button colorScheme="blue" type="submit">Save</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};

export default function Calendar() {
  const [events, setEvents] = useState([]);
  const [currentEvent, setCurrentEvent] = useState(null);
  const { isOpen, onOpen, onClose } = useDisclosure();
  const toast = useToast();
  const calendarRef = useRef(null);
  const currentUser = authService.getCurrentUser();
  const canManageCalendar = currentUser?.role === 'admin';
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');

  const fetchEvents = useCallback(async () => {
    try {
      const data = await calendarService.getEvents();
      setEvents(Array.isArray(data) ? data : []);
    } catch (error) {
      toast({
        title: 'Error fetching calendar',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    }
  }, [toast]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  const handleDateSelect = (selection) => {
    if (!canManageCalendar) return;
    const startDate = selection.startStr.slice(0, 10);
    const endDate = shiftISODate(selection.endStr.slice(0, 10), -1);
    setCurrentEvent({ start_date: startDate, end_date: endDate });
    onOpen();
  };

  const handleEventClick = ({ event }) => {
    if (!canManageCalendar) return;
    setCurrentEvent({
      id: event.id,
      originalId: event.extendedProps.originalId,
      type: event.extendedProps.type,
      title: event.title,
      start_date: event.extendedProps.start_date || toISODate(event.start),
      end_date: event.extendedProps.end_date || toISODate(event.start),
    });
    onOpen();
  };

  const handleCreateOrUpdate = async (data, id, originalId) => {
    try {
      if (id) {
        await calendarService.updateEvent(originalId, data);
      } else {
        await calendarService.createEvent(data);
      }
      await fetchEvents();
      onClose();
      toast({
        title: id ? 'Calendar entry updated' : 'Calendar entry created',
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
    } catch (error) {
      toast({
        title: 'Could not save calendar entry',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    }
  };

  const handleDelete = async (originalId, type) => {
    if (!window.confirm(`Delete this ${type}?`)) return;
    try {
      await calendarService.deleteEvent(originalId, type);
      await fetchEvents();
      onClose();
      toast({ title: 'Calendar entry deleted', status: 'success', duration: 3000 });
    } catch (error) {
      toast({
        title: 'Could not delete calendar entry',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    }
  };

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      {!canManageCalendar && (
        <Alert status="info" borderRadius="md" mb={4}>
          <AlertIcon />
          Calendar entries can only be managed by an administrator.
        </Alert>
      )}
      <Card
        bg={bgColor}
        p={{ base: 4, md: 7 }}
        borderRadius="2xl"
        boxShadow="0 10px 35px rgba(25, 55, 99, 0.08)"
        borderWidth="1px"
        borderColor={useColorModeValue('gray.100', 'gray.700')}
      >
        <Flex justify="space-between" align="center" mb={5} gap={4} wrap="wrap">
          <Box>
            <Text fontSize={{ base: 'xl', md: '2xl' }} fontWeight="700" letterSpacing="-0.02em">
              Academic Calendar
            </Text>
            <Text color={textColor} fontSize="sm" mt={1}>
              Keep important dates, campus events, and holidays in one place.
            </Text>
          </Box>
          {canManageCalendar && (
            <Button
              leftIcon={<PlusIcon className="h-5 w-5" />}
              colorScheme="blue"
              borderRadius="full"
              px={5}
              boxShadow="0 4px 12px rgba(49, 130, 206, 0.22)"
              onClick={() => {
                const today = toISODate(new Date());
                setCurrentEvent({ start_date: today, end_date: today });
                onOpen();
              }}
            >
              Add event or holiday
            </Button>
          )}
        </Flex>

        <HStack spacing={3} mb={4} flexWrap="wrap">
          <HStack spacing={2} px={3} py={1.5} bg="blue.50" borderRadius="full">
            <SparklesIcon style={{ width: 15, height: 15, color: '#3182CE' }} />
            <Text fontSize="xs" fontWeight="semibold" color="blue.800">Academic event</Text>
          </HStack>
          <HStack spacing={2} px={3} py={1.5} bg="orange.50" borderRadius="full">
            <SunIcon style={{ width: 15, height: 15, color: '#C05621' }} />
            <Text fontSize="xs" fontWeight="semibold" color="orange.800">Holiday · no sports classes</Text>
          </HStack>
        </HStack>

        <Box
          minH={{ base: '560px', md: '700px' }}
          p={{ base: 2, md: 4 }}
          borderWidth="1px"
          borderColor={useColorModeValue('gray.200', 'gray.700')}
          borderRadius="xl"
          bg={useColorModeValue('white', 'gray.800')}
          sx={{
            '.fc': { color: useColorModeValue('#334155', '#E2E8F0'), fontFamily: 'inherit' },
            '.fc .fc-toolbar': { gap: '12px', flexWrap: 'wrap' },
            '.fc .fc-toolbar-title': { fontSize: 'clamp(1.05rem, 2vw, 1.35rem)', fontWeight: 700, color: useColorModeValue('#1E293B', '#F7FAFC') },
            '.fc .fc-button': { borderRadius: '999px', border: 0, padding: '7px 14px', fontWeight: 600, boxShadow: 'none', textTransform: 'capitalize' },
            '.fc .fc-button-primary': { backgroundColor: '#EFF6FF', color: '#1D4ED8' },
            '.fc .fc-button-primary:hover, .fc .fc-button-primary:focus': { backgroundColor: '#DBEAFE', color: '#1E40AF', boxShadow: 'none' },
            '.fc .fc-button-primary:not(:disabled).fc-button-active': { backgroundColor: '#2563EB', color: 'white' },
            '.fc .fc-today-button': { backgroundColor: '#1E3A8A', color: 'white' },
            '.fc .fc-scrollgrid, .fc td, .fc th': { borderColor: useColorModeValue('#E2E8F0', '#4A5568') },
            '.fc .fc-col-header-cell': { backgroundColor: useColorModeValue('#F8FAFC', '#2D3748'), padding: '10px 0' },
            '.fc .fc-col-header-cell-cushion': { color: useColorModeValue('#64748B', '#CBD5E0'), fontSize: '0.72rem', fontWeight: 700, textDecoration: 'none', textTransform: 'uppercase', letterSpacing: '0.06em' },
            '.fc .fc-daygrid-day-number': { color: useColorModeValue('#475569', '#E2E8F0'), padding: '8px', textDecoration: 'none', fontSize: '0.8rem' },
            '.fc .fc-day-today': { backgroundColor: `${useColorModeValue('#EFF6FF', '#2A4365')} !important` },
            '.fc .fc-daygrid-event': { margin: '2px 4px', whiteSpace: 'normal' },
            '.fc .fc-event': { borderRadius: '6px', borderWidth: '1px', padding: '2px 4px', cursor: canManageCalendar ? 'pointer' : 'default' },
            '.fc .fc-event.holiday-event': { backgroundColor: '#FFF7ED', borderColor: '#FDBA74', color: '#9A3412' },
            '.fc .fc-event.academic-event': { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE', color: '#1E40AF' },
            '.fc .fc-daygrid-more-link': { color: '#2563EB', fontWeight: 600, fontSize: '0.72rem' },
          }}
        >
          <FullCalendar
            ref={calendarRef}
            plugins={[dayGridPlugin, interactionPlugin]}
            headerToolbar={{
              left: 'prev,next today',
              center: 'title',
              right: 'dayGridMonth',
            }}
            initialView="dayGridMonth"
            editable={false}
            selectable={canManageCalendar}
            selectMirror
            dayMaxEvents
            weekends
            events={events}
            select={handleDateSelect}
            eventClick={handleEventClick}
            eventClassNames={({ event }) => [
              event.extendedProps.type === 'holiday' ? 'holiday-event' : 'academic-event',
            ]}
            eventContent={({ event }) => {
              const isHoliday = event.extendedProps.type === 'holiday';
              return (
                <Flex align="center" gap={1.5} minW={0} px={0.5}>
                  {isHoliday
                    ? <SunIcon style={{ width: 13, height: 13, flexShrink: 0, color: '#C2410C' }} />
                    : <SparklesIcon style={{ width: 12, height: 12, flexShrink: 0, color: '#2563EB' }} />}
                  {isHoliday && (
                    <Badge
                      bg="orange.100"
                      color="orange.900"
                      borderRadius="sm"
                      fontSize="9px"
                      lineHeight="1.3"
                      px={1}
                      flexShrink={0}
                    >
                      HOLIDAY
                    </Badge>
                  )}
                  <Text fontSize="xs" fontWeight="semibold" isTruncated title={event.title}>
                    {event.title}
                  </Text>
                </Flex>
              );
            }}
            height="auto"
          />
        </Box>
      </Card>

      <EventModal
        isOpen={isOpen}
        onClose={onClose}
        initialData={currentEvent}
        onSave={handleCreateOrUpdate}
        onDelete={handleDelete}
      />
    </Box>
  );
}
