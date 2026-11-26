// src/pages/SportsMasterClassEventSetup.jsx
// Admin screen: Create/edit/close MasterClass events with term dropdown
import React, { useState, useEffect, useCallback } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, IconButton, Flex, Text, Card,
  useToast, useColorModeValue, Input, InputGroup, InputLeftElement,
  Stack, Spinner, HStack, VStack, Button, ButtonGroup, Badge, Heading,
  Select, Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton,
  ModalBody, ModalFooter, useDisclosure, FormControl, FormLabel, Textarea,
  Tooltip, SimpleGrid, Stat, StatLabel, StatNumber, StatHelpText,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon, PlusIcon, PencilSquareIcon, ArrowPathIcon,
  XMarkIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon,
} from '@heroicons/react/24/outline';
import { sportsMasterClassService } from '../services/sportsMasterClassService';

const MASTERCLASS_TERMS = [
  { label: 'Term-1', value: 1 },
  { label: 'Term-2', value: 2 },
  { label: 'Term-3', value: 3 },
  { label: 'Term-4', value: 4 },
];

const STATUS_COLORS = {
  ACTIVE: 'green',
  CLOSED: 'gray',
  CANCELLED: 'red',
};

export default function SportsMasterClassEventSetup() {
  const cmv1 = useColorModeValue('gray.50', 'gray.700'); // hoisted: Rules of Hooks
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [termFilter, setTermFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Modal state
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [editingEvent, setEditingEvent] = useState(null);
  const [formData, setFormData] = useState({
    event_name: '', term: '', event_date: '', start_time: '', end_time: '',
    venue: '', boost_percentage: '10', notes: '', status: 'ACTIVE',
  });
  const [submitting, setSubmitting] = useState(false);

  const toast = useToast();
  const cardBg = useColorModeValue('white', 'gray.800');
  const headerBg = useColorModeValue('gray.50', 'gray.700');

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 20, search };
      if (termFilter) params.term = termFilter;
      if (statusFilter) params.status = statusFilter;
      const data = await sportsMasterClassService.getEvents(params);
      setEvents(data.data || []);
      setTotalPages(data.pages || 1);
      setTotal(data.total || 0);
    } catch (error) {
      toast({ title: 'Error loading events', description: error.message, status: 'error', duration: 4000 });
    } finally {
      setLoading(false);
    }
  }, [page, search, termFilter, statusFilter, toast]);

  useEffect(() => { fetchEvents(); }, [fetchEvents]);

  const handleCreateNew = () => {
    setEditingEvent(null);
    setFormData({
      event_name: '', term: '', event_date: '', start_time: '', end_time: '',
      venue: '', boost_percentage: '10', notes: '', status: 'ACTIVE',
    });
    onOpen();
  };

  const handleEdit = (event) => {
    setEditingEvent(event);
    setFormData({
      event_name: event.event_name || '',
      term: event.term || '',
      event_date: event.event_date ? event.event_date.split('T')[0] : '',
      start_time: event.start_time || '',
      end_time: event.end_time || '',
      venue: event.venue || '',
      boost_percentage: String(event.boost_percentage || 10),
      notes: event.notes || '',
      status: event.status || 'ACTIVE',
    });
    onOpen();
  };

  const handleSubmit = async () => {
    if (!formData.event_name || !formData.term || !formData.event_date || !formData.start_time || !formData.end_time) {
      toast({ title: 'Missing required fields', status: 'warning', duration: 3000 });
      return;
    }
    setSubmitting(true);
    try {
      if (editingEvent) {
        await sportsMasterClassService.updateEvent(editingEvent.event_uid, {
          ...formData,
          boost_percentage: parseFloat(formData.boost_percentage),
        });
        toast({ title: 'Event updated', status: 'success', duration: 3000 });
      } else {
        await sportsMasterClassService.createEvent({
          ...formData,
          boost_percentage: parseFloat(formData.boost_percentage),
        });
        toast({ title: 'Event created', status: 'success', duration: 3000 });
      }
      onClose();
      fetchEvents();
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (eventUid, newStatus) => {
    try {
      await sportsMasterClassService.updateEventStatus(eventUid, newStatus);
      toast({ title: `Event ${newStatus.toLowerCase()}`, status: 'success', duration: 3000 });
      fetchEvents();
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
    }
  };

  const handleRecalculate = async (eventUid) => {
    try {
      await sportsMasterClassService.recalculateEventBoosts(eventUid);
      toast({ title: 'Boosts recalculated', status: 'success', duration: 3000 });
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <Flex justify="space-between" align="center" mb={6} flexWrap="wrap" gap={3}>
        <Box>
          <Heading size="lg" color="vrv.500">MasterClass Events</Heading>
          <Text fontSize="sm" color="gray.500" mt={1}>
            Create and manage Sports MasterClass events • {total} event{total !== 1 ? 's' : ''} total
          </Text>
        </Box>
        <Button
          leftIcon={<Box as={PlusIcon} w={4} h={4} />}
          colorScheme="blue" size="sm"
          onClick={handleCreateNew}
        >
          Create Event
        </Button>
      </Flex>

      {/* Filters */}
      <Card bg={cardBg} p={4} mb={4} shadow="sm" borderRadius="lg">
        <Stack direction={{ base: 'column', md: 'row' }} spacing={3}>
          <InputGroup maxW="300px">
            <InputLeftElement><Box as={MagnifyingGlassIcon} w={4} h={4} color="gray.400" /></InputLeftElement>
            <Input
              placeholder="Search events…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              size="sm"
            />
          </InputGroup>
          <Select placeholder="All Terms" size="sm" maxW="160px" value={termFilter} onChange={(e) => { setTermFilter(e.target.value); setPage(1); }}>
            {MASTERCLASS_TERMS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
          <Select placeholder="All Statuses" size="sm" maxW="160px" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="ACTIVE">Active</option>
            <option value="CLOSED">Closed</option>
            <option value="CANCELLED">Cancelled</option>
          </Select>
        </Stack>
      </Card>

      {/* Table */}
      <Card bg={cardBg} shadow="sm" borderRadius="lg" overflow="hidden">
        {loading ? (
          <Flex justify="center" p={10}><Spinner size="lg" color="blue.500" /></Flex>
        ) : events.length === 0 ? (
          <Flex justify="center" p={10}><Text color="gray.500">No events found</Text></Flex>
        ) : (
          <Box overflowX="auto">
            <Table variant="simple" size="sm">
              <Thead bg={headerBg}>
                <Tr>
                  <Th>Event UID</Th>
                  <Th>Event Name</Th>
                  <Th>Term</Th>
                  <Th>Date</Th>
                  <Th>Time</Th>
                  <Th>Venue</Th>
                  <Th>Boost</Th>
                  <Th>Status</Th>
                  <Th>Actions</Th>
                </Tr>
              </Thead>
              <Tbody>
                {events.map(event => (
                  <Tr key={event.id} _hover={{ bg: cmv1 }}>
                    <Td fontFamily="mono" fontSize="xs" color="gray.600">{event.event_uid || '—'}</Td>
                    <Td fontWeight="medium" maxW="200px" isTruncated>{event.event_name}</Td>
                    <Td>{MASTERCLASS_TERMS.find(t => t.value === Number(event.term))?.label || event.term}</Td>
                    <Td fontSize="sm">{formatDate(event.event_date)}</Td>
                    <Td fontSize="sm">{event.start_time} – {event.end_time}</Td>
                    <Td fontSize="sm" maxW="120px" isTruncated>{event.venue || '—'}</Td>
                    <Td><Badge colorScheme="purple">+{event.boost_percentage}%</Badge></Td>
                    <Td>
                      <Badge colorScheme={STATUS_COLORS[event.status] || 'gray'}>
                        {event.status}
                      </Badge>
                    </Td>
                    <Td>
                      <HStack spacing={1}>
                        <Tooltip label="Edit event">
                          <IconButton
                            icon={<Box as={PencilSquareIcon} w={4} h={4} />}
                            size="xs" variant="ghost" colorScheme="blue"
                            onClick={() => handleEdit(event)}
                            isDisabled={event.status === 'CLOSED'}
                            aria-label="Edit event"
                          />
                        </Tooltip>
                        <Tooltip label="Recalculate boosts">
                          <IconButton
                            icon={<Box as={ArrowPathIcon} w={4} h={4} />}
                            size="xs" variant="ghost" colorScheme="purple"
                            onClick={() => handleRecalculate(event.event_uid)}
                            aria-label="Recalculate boosts"
                          />
                        </Tooltip>
                        {event.status === 'ACTIVE' && (
                          <>
                            <Tooltip label="Close event">
                              <IconButton
                                icon={<Box as={XMarkIcon} w={4} h={4} />}
                                size="xs" variant="ghost" colorScheme="orange"
                                onClick={() => handleStatusChange(event.event_uid, 'CLOSED')}
                                aria-label="Close event"
                              />
                            </Tooltip>
                          </>
                        )}
                        {event.status === 'CLOSED' && (
                          <Tooltip label="Re-activate event">
                            <IconButton
                              icon={<Box as={CheckIcon} w={4} h={4} />}
                              size="xs" variant="ghost" colorScheme="green"
                              onClick={() => handleStatusChange(event.event_uid, 'ACTIVE')}
                              aria-label="Re-activate event"
                            />
                          </Tooltip>
                        )}
                      </HStack>
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </Box>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <Flex justify="space-between" align="center" p={3} borderTop="1px solid" borderColor="gray.100">
            <Text fontSize="xs" color="gray.500">Page {page} of {totalPages}</Text>
            <ButtonGroup size="xs" variant="outline">
              <IconButton icon={<Box as={ChevronLeftIcon} w={4} h={4} />} onClick={() => setPage(p => Math.max(1, p - 1))} isDisabled={page <= 1} aria-label="Previous" />
              <IconButton icon={<Box as={ChevronRightIcon} w={4} h={4} />} onClick={() => setPage(p => Math.min(totalPages, p + 1))} isDisabled={page >= totalPages} aria-label="Next" />
            </ButtonGroup>
          </Flex>
        )}
      </Card>

      {/* Create/Edit Modal */}
      <Modal isOpen={isOpen} onClose={onClose} size="xl" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{editingEvent ? 'Edit Event' : 'Create New Event'}</ModalHeader>
          <ModalCloseButton />
          <ModalBody pb={6}>
            <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
              <FormControl isRequired>
                <FormLabel fontSize="sm">Event Name</FormLabel>
                <Input size="sm" placeholder="e.g. MasterClass Sports Day 1"
                  value={formData.event_name}
                  onChange={(e) => setFormData(f => ({ ...f, event_name: e.target.value }))}
                />
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">Term</FormLabel>
                <Select size="sm" placeholder="Select term" value={formData.term}
                  onChange={(e) => setFormData(f => ({ ...f, term: e.target.value }))}>
                  {MASTERCLASS_TERMS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </Select>
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">Event Date</FormLabel>
                <Input size="sm" type="date" value={formData.event_date}
                  onChange={(e) => setFormData(f => ({ ...f, event_date: e.target.value }))}
                />
              </FormControl>
              <FormControl>
                <FormLabel fontSize="sm">Venue</FormLabel>
                <Input size="sm" placeholder="e.g. Main Auditorium" value={formData.venue}
                  onChange={(e) => setFormData(f => ({ ...f, venue: e.target.value }))}
                />
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">Start Time</FormLabel>
                <Input size="sm" type="time" value={formData.start_time}
                  onChange={(e) => setFormData(f => ({ ...f, start_time: e.target.value }))}
                />
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">End Time</FormLabel>
                <Input size="sm" type="time" value={formData.end_time}
                  onChange={(e) => setFormData(f => ({ ...f, end_time: e.target.value }))}
                />
              </FormControl>
              <FormControl>
                <FormLabel fontSize="sm">Boost Percentage</FormLabel>
                <Input size="sm" type="number" value={formData.boost_percentage}
                  onChange={(e) => setFormData(f => ({ ...f, boost_percentage: e.target.value }))}
                />
              </FormControl>
              {editingEvent && (
                <FormControl>
                  <FormLabel fontSize="sm">Status</FormLabel>
                  <Select size="sm" value={formData.status}
                    onChange={(e) => setFormData(f => ({ ...f, status: e.target.value }))}>
                    <option value="ACTIVE">Active</option>
                    <option value="CLOSED">Closed</option>
                    <option value="CANCELLED">Cancelled</option>
                  </Select>
                </FormControl>
              )}
            </SimpleGrid>
            <FormControl mt={4}>
              <FormLabel fontSize="sm">Notes</FormLabel>
              <Textarea size="sm" rows={2} placeholder="Optional notes…" value={formData.notes}
                onChange={(e) => setFormData(f => ({ ...f, notes: e.target.value }))}
              />
            </FormControl>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={onClose} size="sm">Cancel</Button>
            <Button colorScheme="blue" size="sm" onClick={handleSubmit} isLoading={submitting}>
              {editingEvent ? 'Save Changes' : 'Create Event'}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}
