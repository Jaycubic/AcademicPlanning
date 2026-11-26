// src/pages/SportsMasterClassRegistrationSettings.jsx
// Admin screen: Registration window open/close, emergency override, fee display
import React, { useState, useEffect, useCallback } from 'react';
import {
  Box, Flex, Text, Card, useToast, useColorModeValue, VStack, HStack,
  Button, Heading, FormControl, FormLabel, Input, Switch, Badge,
  Alert, AlertIcon, AlertTitle, AlertDescription, Divider, Spinner,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton,
  ModalBody, ModalFooter, useDisclosure, Stat, StatLabel, StatNumber,
  StatHelpText, SimpleGrid, Icon, Textarea,
} from '@chakra-ui/react';
import {
  ShieldExclamationIcon, ClockIcon, CurrencyDollarIcon, CheckCircleIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import { sportsMasterClassService } from '../services/sportsMasterClassService';

// Convert UTC or date string to local "YYYY-MM-DDTHH:mm" for datetime-local input without timezone shift
const toDateTimeLocalString = (dateInput) => {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
};

// Parse "YYYY-MM-DDTHH:mm" reliably into a Date object in the local timezone
const parseDateTimeLocal = (str) => {
  if (!str) return null;
  const [datePart, timePart] = str.split('T');
  if (!datePart || !timePart) return new Date(str);
  const [year, month, day] = datePart.split('-').map(Number);
  const [hours, minutes] = timePart.split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes, 0, 0);
};

export default function SportsMasterClassRegistrationSettings() {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Form state for window dates
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');

  // Emergency override modal
  const { isOpen: isEmergencyOpen, onOpen: onEmergencyOpen, onClose: onEmergencyClose } = useDisclosure();
  const [emergencyNote, setEmergencyNote] = useState('');
  const [togglingEmergency, setTogglingEmergency] = useState(false);

  const toast = useToast();
  const cardBg = useColorModeValue('white', 'gray.800');

  const fetchSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await sportsMasterClassService.getSettings();
      const data = res.data;
      setSettings(data);
      // Format dates for datetime-local input in local timezone
      if (data.opens_at) {
        setOpensAt(toDateTimeLocalString(data.opens_at));
      }
      if (data.closes_at) {
        setClosesAt(toDateTimeLocalString(data.closes_at));
      }
    } catch (error) {
      toast({ title: 'Error loading settings', description: error.message, status: 'error', duration: 4000 });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchSettings(); }, [fetchSettings]);

  const handleSaveWindow = async () => {
    if (!opensAt || !closesAt) {
      toast({ title: 'Both dates are required', status: 'warning', duration: 3000 });
      return;
    }
    const opensDate = parseDateTimeLocal(opensAt);
    const closesDate = parseDateTimeLocal(closesAt);
    if (!opensDate || !closesDate || isNaN(opensDate.getTime()) || isNaN(closesDate.getTime())) {
      toast({ title: 'Invalid date/time format', status: 'warning', duration: 3000 });
      return;
    }
    if (closesDate <= opensDate) {
      toast({ title: 'Closes At must be after Opens At', status: 'warning', duration: 3000 });
      return;
    }
    setSaving(true);
    try {
      await sportsMasterClassService.updateSettings({
        opens_at: opensDate.toISOString(),
        closes_at: closesDate.toISOString(),
      });
      toast({ title: 'Registration window updated', status: 'success', duration: 3000 });
      fetchSettings();
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
    } finally {
      setSaving(false);
    }
  };

  const handleEmergencyToggle = async () => {
    const newState = !settings.emergency_override_active;
    if (newState) {
      // Show confirmation for turning ON
      onEmergencyOpen();
    } else {
      // Turning OFF: do it directly
      setTogglingEmergency(true);
      try {
        await sportsMasterClassService.toggleEmergencyOverride(false, emergencyNote || '');
        toast({ title: 'Emergency override deactivated', status: 'info', duration: 3000 });
        fetchSettings();
      } catch (error) {
        toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
      } finally {
        setTogglingEmergency(false);
      }
    }
  };

  const confirmEmergencyOn = async () => {
    setTogglingEmergency(true);
    try {
      await sportsMasterClassService.toggleEmergencyOverride(true, emergencyNote);
      toast({ title: 'Emergency override activated', description: 'Students can now register regardless of the window.', status: 'warning', duration: 5000 });
      onEmergencyClose();
      setEmergencyNote('');
      fetchSettings();
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
    } finally {
      setTogglingEmergency(false);
    }
  };

  const formatDateTime = (dateStr) => {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true,
    });
  };

  if (loading) {
    return (
      <Flex justify="center" align="center" minH="400px">
        <Spinner size="lg" color="blue.500" />
      </Flex>
    );
  }

  return (
    <Box p={{ base: 4, md: 6 }} maxW="900px" mx="auto">
      <Heading size="lg" color="vrv.500" mb={1}>Registration Settings</Heading>
      <Text fontSize="sm" color="gray.500" mb={6}>
        Control the MasterClass registration window and emergency override
      </Text>

      {/* Current Status Card */}
      <Card bg={cardBg} p={5} mb={5} shadow="sm" borderRadius="lg" borderLeft="4px solid"
        borderLeftColor={settings?.is_open ? 'green.400' : 'red.400'}>
        <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4}>
          <Stat>
            <StatLabel fontSize="xs" color="gray.500">Registration Status</StatLabel>
            <StatNumber fontSize="lg">
              <Badge colorScheme={settings?.is_open ? 'green' : 'red'} fontSize="md" px={3} py={1}>
                {settings?.is_open ? '● OPEN' : '● CLOSED'}
              </Badge>
            </StatNumber>
            <StatHelpText fontSize="xs">
              {settings?.emergency_override_active ? 'Emergency override active' : 'Normal schedule'}
            </StatHelpText>
          </Stat>
          <Stat>
            <StatLabel fontSize="xs" color="gray.500">Current Fee</StatLabel>
            <StatNumber fontSize="xl" color={settings?.emergency_override_active ? 'orange.500' : 'green.600'}>
              ₹{settings?.current_fee || 200}
            </StatNumber>
            <StatHelpText fontSize="xs">
              {settings?.emergency_override_active ? 'Emergency rate (₹300)' : 'Regular rate (₹200)'}
            </StatHelpText>
          </Stat>
          <Stat>
            <StatLabel fontSize="xs" color="gray.500">Window</StatLabel>
            <StatNumber fontSize="sm">{formatDateTime(settings?.opens_at)}</StatNumber>
            <StatHelpText fontSize="xs">to {formatDateTime(settings?.closes_at)}</StatHelpText>
          </Stat>
        </SimpleGrid>
      </Card>

      {/* Registration Window Config */}
      <Card bg={cardBg} p={5} mb={5} shadow="sm" borderRadius="lg">
        <HStack mb={4}>
          <Box as={ClockIcon} w={5} h={5} color="blue.500" />
          <Heading size="sm">Registration Window</Heading>
        </HStack>
        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4} mb={4}>
          <FormControl>
            <FormLabel fontSize="sm">Opens At</FormLabel>
            <Input size="sm" type="datetime-local" value={opensAt}
              onChange={(e) => setOpensAt(e.target.value)}
            />
          </FormControl>
          <FormControl>
            <FormLabel fontSize="sm">Closes At</FormLabel>
            <Input size="sm" type="datetime-local" value={closesAt}
              onChange={(e) => setClosesAt(e.target.value)}
            />
          </FormControl>
        </SimpleGrid>
        <Button colorScheme="blue" size="sm" onClick={handleSaveWindow} isLoading={saving}>
          Save Window
        </Button>
      </Card>

      {/* Emergency Override */}
      <Card bg={cardBg} p={5} shadow="sm" borderRadius="lg"
        border={settings?.emergency_override_active ? '2px solid' : '1px solid'}
        borderColor={settings?.emergency_override_active ? 'orange.400' : 'gray.200'}
      >
        <HStack mb={4}>
          <Box as={ShieldExclamationIcon} w={5} h={5} color={settings?.emergency_override_active ? 'orange.500' : 'gray.500'} />
          <Heading size="sm" color={settings?.emergency_override_active ? 'orange.600' : 'inherit'}>
            Emergency Override
          </Heading>
        </HStack>

        {settings?.emergency_override_active && (
          <Alert status="warning" borderRadius="md" mb={4} fontSize="sm">
            <AlertIcon />
            <Box>
              <AlertTitle fontSize="sm">Emergency: Registration form is OPEN regardless of the window above</AlertTitle>
              <AlertDescription fontSize="xs">
                Students are being charged ₹300 (emergency rate).
                {settings.emergency_activated_by_username && (
                  <> Activated by <strong>{settings.emergency_activated_by_username}</strong> at {formatDateTime(settings.emergency_activated_at)}.</>
                )}
              </AlertDescription>
            </Box>
          </Alert>
        )}

        <Flex align="center" justify="space-between" mb={3}>
          <VStack align="start" spacing={0}>
            <Text fontSize="sm" fontWeight="medium">
              {settings?.emergency_override_active ? 'Emergency override is ON' : 'Emergency override is OFF'}
            </Text>
            <Text fontSize="xs" color="gray.500">
              When ON, students can register immediately regardless of the configured window.
            </Text>
          </VStack>
          <Switch
            size="lg"
            colorScheme="orange"
            isChecked={settings?.emergency_override_active || false}
            onChange={handleEmergencyToggle}
            isDisabled={togglingEmergency}
          />
        </Flex>

        {settings?.emergency_override_active && settings?.emergency_activated_by_username && (
          <Box bg="orange.50" p={3} borderRadius="md" mt={2}>
            <Text fontSize="xs" color="orange.700">
              <strong>Activated by:</strong> {settings.emergency_activated_by_username}
            </Text>
            <Text fontSize="xs" color="orange.700">
              <strong>At:</strong> {formatDateTime(settings.emergency_activated_at)}
            </Text>
            {settings.emergency_override_note && (
              <Text fontSize="xs" color="orange.700" mt={1}>
                <strong>Note:</strong> {settings.emergency_override_note}
              </Text>
            )}
          </Box>
        )}
      </Card>

      {/* Emergency Confirmation Modal */}
      <Modal isOpen={isEmergencyOpen} onClose={onEmergencyClose} size="md" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader fontSize="md" color="orange.600">
            <HStack>
              <Box as={ExclamationTriangleIcon} w={5} h={5} />
              <Text>Turn on emergency access?</Text>
            </HStack>
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Text fontSize="sm" mb={3}>
              Students will be able to register <strong>immediately</strong>, regardless of the configured window.
              The fee displayed will switch to <strong>₹300</strong> (emergency rate).
            </Text>
            <FormControl>
              <FormLabel fontSize="sm">Note (optional)</FormLabel>
              <Textarea size="sm" placeholder="Reason for emergency activation…" rows={2}
                value={emergencyNote} onChange={(e) => setEmergencyNote(e.target.value)}
              />
            </FormControl>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={onEmergencyClose} size="sm">Cancel</Button>
            <Button colorScheme="orange" size="sm" onClick={confirmEmergencyOn} isLoading={togglingEmergency}>
              Activate Emergency Override
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}
