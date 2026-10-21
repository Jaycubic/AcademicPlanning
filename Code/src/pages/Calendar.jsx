import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Card,
  Flex,
  FormControl,
  FormLabel,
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
import { PlusIcon } from '@heroicons/react/24/outline';
import { authService } from '../services/authService';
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
      <Card bg={bgColor} p={6} borderRadius="lg" boxShadow="md">
        <Flex justify="space-between" align="center" mb={6} gap={4} wrap="wrap">
          <Box>
            <Text fontSize="2xl" fontWeight="bold">Academic Calendar</Text>
            <Text color={textColor}>View and manage academic events and holidays</Text>
          </Box>
          {canManageCalendar && (
            <Button
              leftIcon={<PlusIcon className="h-5 w-5" />}
              colorScheme="blue"
              onClick={() => {
                const today = toISODate(new Date());
                setCurrentEvent({ start_date: today, end_date: today });
                onOpen();
              }}
            >
              Add Event or Holiday
            </Button>
          )}
        </Flex>

        <Box height="700px">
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
            height="100%"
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
