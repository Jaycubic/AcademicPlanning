import React, { useState, useEffect, useRef } from 'react';
import {
  Box,
  Card,
  Flex,
  Text,
  useColorModeValue,
  useToast,
  Button,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalFooter,
  ModalBody,
  ModalCloseButton,
  FormControl,
  FormLabel,
  Input,
  Select,
  RadioGroup,
  Radio,
  Stack,
  useDisclosure,
  IconButton
} from '@chakra-ui/react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import { calendarService } from '../services/calendarService';
import { PlusIcon, TrashIcon } from '@heroicons/react/24/outline'; // Adjust icon import based on availability

// Custom Event Modal
const EventModal = ({ isOpen, onClose, initialData, onSave, onDelete }) => {
  const [formData, setFormData] = useState({
    type: 'event', // 'event' or 'holiday'
    title: '',
    start_date: '',
    end_date: '',
    day: '',
    start_day: '',
    end_day: '',
    id: null,
    originalId: null
  });

  useEffect(() => {
    if (initialData) {
      // If editing existing event
      if (initialData.extendedProps) {
         setFormData({
            type: initialData.extendedProps.type,
            title: initialData.title,
            start_date: initialData.startStr.split('T')[0], // Extract YYYY-MM-DD
            end_date: initialData.endStr ? new Date(new Date(initialData.endStr).getTime() - 86400000).toISOString().split('T')[0] : '', // Adjust exclusive end date
            day: initialData.extendedProps.day || '',
            start_day: initialData.extendedProps.start_day || '',
            end_day: initialData.extendedProps.end_day || '',
            id: initialData.id,
            originalId: initialData.extendedProps.originalId || initialData.id.split('-')[1] // Fallback parsing
         });
      } else {
        // New event from date click
        setFormData({
            type: 'event',
            title: '',
            start_date: initialData.startStr,
            end_date: initialData.endStr ? new Date(new Date(initialData.endStr).getTime() - 86400000).toISOString().split('T')[0] : '',
            day: '',
            start_day: '',
            end_day: '',
            id: null
        })
      }
    }
  }, [initialData]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const calculateDay = (dateStr) => {
      if (!dateStr) return '';
      const date = new Date(dateStr);
      return date.toLocaleDateString('en-US', { weekday: 'long' });
  }

  // Auto-calculate days when dates change
  useEffect(() => {
      if (formData.start_date) {
         const day = calculateDay(formData.start_date);
         setFormData(prev => ({ ...prev, start_day: day, day: day }));
      }
  }, [formData.start_date]);
  
  useEffect(() => {
    if (formData.end_date) {
        setFormData(prev => ({ ...prev, end_day: calculateDay(formData.end_date) }));
    }
  }, [formData.end_date]);


  const handleSave = () => {
    // Prepare payload based on type
    let payload = { type: formData.type };
    if (formData.type === 'event') {
        payload = {
            ...payload,
            event_name: formData.title,
            start_date: formData.start_date,
            end_date: formData.end_date || null,
            start_day: formData.start_day,
            end_day: formData.end_day
        }
    } else {
        payload = {
            ...payload,
            holiday: formData.title,
            date: formData.start_date,
            day: formData.day
        }
    }
    onSave(payload, formData.id, formData.originalId, formData.type);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>{formData.id ? 'Edit Event' : 'Add Event'}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <Stack spacing={4}>
            {!formData.id && (
                <FormControl>
                <FormLabel>Type</FormLabel>
                <RadioGroup onChange={(val) => setFormData({...formData, type: val})} value={formData.type}>
                    <Stack direction='row'>
                    <Radio value='event'>Event</Radio>
                    <Radio value='holiday'>Holiday</Radio>
                    </Stack>
                </RadioGroup>
                </FormControl>
            )}

            <FormControl isRequired>
              <FormLabel>{formData.type === 'event' ? 'Event Name' : 'Holiday Name'}</FormLabel>
              <Input name="title" value={formData.title} onChange={handleChange} />
            </FormControl>

            <FormControl isRequired>
              <FormLabel>Start Date</FormLabel>
              <Input type="date" name="start_date" value={formData.start_date} onChange={handleChange} />
            </FormControl>

            {formData.type === 'event' && (
                 <FormControl>
                 <FormLabel>End Date</FormLabel>
                 <Input type="date" name="end_date" value={formData.end_date} onChange={handleChange} />
               </FormControl>
            )}

             {formData.type === 'event' ? (
                 <Flex gap={4}>
                    <FormControl>
                        <FormLabel>Start Day</FormLabel>
                        <Input name="start_day" value={formData.start_day} isReadOnly />
                    </FormControl>
                    <FormControl>
                        <FormLabel>End Day</FormLabel>
                        <Input name="end_day" value={formData.end_day} isReadOnly />
                    </FormControl>
                 </Flex>
             ) : (
                <FormControl>
                    <FormLabel>Day</FormLabel>
                    <Input name="day" value={formData.day} isReadOnly />
                </FormControl>
             )}


          </Stack>
        </ModalBody>
        <ModalFooter>
          {formData.id && (
             <Button colorScheme="red" mr={3} onClick={() => onDelete(formData.originalId, formData.type)}>
               Delete
             </Button>
          )}
          <Button variant="ghost" mr={3} onClick={onClose}>Cancel</Button>
          <Button colorScheme="blue" onClick={handleSave}>Save</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};

const Calendar = () => {
  const [events, setEvents] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [currentEvent, setCurrentEvent] = useState(null);
  const toast = useToast();
  const calendarRef = useRef(null);

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');


  const fetchEvents = async () => {
    try {
      const data = await calendarService.getEvents();
      setEvents(data);
    } catch (error) {
      toast({
        title: 'Error fetching events',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

  const handleDateSelect = (selectInfo) => {
    setCurrentEvent({
        startStr: selectInfo.startStr,
        endStr: selectInfo.endStr,
        allDay: selectInfo.allDay
    });
    setIsOpen(true);
  };

  const handleEventClick = (clickInfo) => {
    setCurrentEvent(clickInfo.event);
    setIsOpen(true);
  };

  const handleCreateOrUpdate = async (data, id, originalId, type) => {
      try {
          if (id) {
              await calendarService.updateEvent(originalId, { ...data, type }); // Pass type for controller logic
              toast({ title: 'Success', description: 'Updated successfully', status: 'success' });
          } else {
              await calendarService.createEvent(data);
              toast({ title: 'Success', description: 'Created successfully', status: 'success' });
          }
          setIsOpen(false);
          fetchEvents();
      } catch (error) {
          toast({ title: 'Error', description: error.message, status: 'error' });
      }
  };

  const handleDelete = async (originalId, type) => {
      if (window.confirm(`Are you sure you want to delete this ${type}?`)) {
          try {
              await calendarService.deleteEvent(originalId, type);
              toast({ title: 'Success', description: 'Deleted successfully', status: 'success' });
              setIsOpen(false);
              fetchEvents();
          } catch (error) {
            toast({ title: 'Error', description: error.message, status: 'error' });
          }
      }
  }

  return (
    <Box p={8}>
      <Card bg={bgColor} p={6} borderRadius="lg" boxShadow="md">
        <Flex justify="space-between" align="center" mb={6}>
            <Box>
                <Text fontSize="2xl" fontWeight="bold">Academic Calendar</Text>
                <Text color={textColor}>View and manage academic events and holidays</Text>
            </Box>
            <Button leftIcon={<PlusIcon className="h-5 w-5"/>} colorScheme="blue" onClick={() => { setCurrentEvent({ startStr: new Date().toISOString().substring(0, 10)}); setIsOpen(true); }}>
                Add Event
            </Button>
        </Flex>
        
        <Box height="700px">
            <FullCalendar
            ref={calendarRef}
            plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
            headerToolbar={{
                left: 'prev,next today',
                center: 'title',
                right: 'dayGridMonth,timeGridWeek'
            }}
            initialView='dayGridMonth'
            editable={true}
            selectable={true}
            selectMirror={true}
            dayMaxEvents={true}
            weekends={true}
            events={events}
            select={handleDateSelect}
            eventClick={handleEventClick}
            height="100%"
            />
        </Box>
      </Card>

      <EventModal 
        isOpen={isOpen} 
        onClose={() => setIsOpen(false)} 
        initialData={currentEvent} 
        onSave={handleCreateOrUpdate}
        onDelete={handleDelete}
      />
    </Box>
  );
};

export default Calendar;
