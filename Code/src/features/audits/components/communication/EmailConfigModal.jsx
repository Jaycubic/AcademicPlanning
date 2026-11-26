// components/communication/EmailConfigModal.jsx
// Extracted verbatim from AuditCommunicationDashboard inline function.
import React, { useState, useEffect, useCallback } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalCloseButton,
  Box, Flex, VStack, HStack, Text, Badge, Icon, Button, IconButton,
  Input, FormControl, FormLabel, FormHelperText, Switch,
  Spinner, Alert, AlertIcon, AlertDescription, Divider, Tooltip,
  useColorModeValue, useToast,
} from '@chakra-ui/react';
import {
  Cog6ToothIcon, PlusIcon, TrashIcon, CheckCircleIcon, BoltIcon,
} from '@heroicons/react/24/outline';
import { communicationService } from '../../services/communicationService';

export default function EmailConfigModal({ isOpen, onClose }) {
  const toast    = useToast();
  const cardBg   = useColorModeValue('white', 'gray.800');
  const [configs, setConfigs]   = useState([]);
  const [loading, setLoading]   = useState(false);
  const [testingId, setTestingId] = useState(null);
  const [saving, setSaving]     = useState(false);
  const [form, setForm] = useState({
    label: '', email_user: '', email_pass: '', from_name: '', is_default: false,
  });

  const loadConfigs = useCallback(async () => {
    setLoading(true);
    try { setConfigs(await communicationService.getEmailConfigs()); }
    catch { toast({ title: 'Failed to load configs', status: 'error', duration: 3000 }); }
    finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { if (isOpen) loadConfigs(); }, [isOpen, loadConfigs]);

  const handleSave = async () => {
    if (!form.label || !form.email_user || !form.email_pass) {
      toast({ title: 'Label, Email, and Password are required', status: 'warning', duration: 3000 }); return;
    }
    setSaving(true);
    try {
      await communicationService.createEmailConfig(form);
      toast({ title: 'Configuration saved & verified ✓', status: 'success', duration: 3000 });
      setForm({ label: '', email_user: '', email_pass: '', from_name: '', is_default: false });
      loadConfigs();
    } catch (err) {
      toast({ title: err.response?.data?.message || 'Save failed', status: 'error', duration: 5000 });
    } finally { setSaving(false); }
  };

  const handleTest = async (id) => {
    setTestingId(id);
    try {
      await communicationService.testEmailConfig(id);
      toast({ title: 'SMTP verified ✓', status: 'success', duration: 3000 });
    } catch (err) {
      toast({ title: err.response?.data?.message || 'Test failed', status: 'error', duration: 5000 });
    } finally { setTestingId(null); }
  };

  const handleSetDefault = async (id) => {
    try {
      await communicationService.setDefaultConfig(id);
      toast({ title: 'Default sender updated', status: 'success', duration: 2000 });
      loadConfigs();
    } catch { toast({ title: 'Failed to set default', status: 'error', duration: 3000 }); }
  };

  const handleDelete = async (id) => {
    try {
      await communicationService.deleteEmailConfig(id);
      toast({ title: 'Deleted', status: 'info', duration: 2000 });
      loadConfigs();
    } catch { toast({ title: 'Failed to delete', status: 'error', duration: 3000 }); }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent borderRadius="8px">
        <ModalHeader borderBottom="1px solid #E2E8F0" pb={3}>
          <HStack>
            <Icon as={Cog6ToothIcon} boxSize={4} color="#6B7280" />
            <Text fontSize="15px" fontWeight={700}>Email Sender Configuration</Text>
          </HStack>
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={6}>
          {/* Existing configs */}
          {loading ? <Spinner /> : (
            <VStack align="stretch" spacing={2} mb={5}>
              {configs.length === 0 && (
                <Alert status="info" borderRadius="6px">
                  <AlertIcon />
                  <AlertDescription fontSize="13px">No sender accounts configured yet.</AlertDescription>
                </Alert>
              )}
              {configs.map(cfg => (
                <Box key={cfg.id} p={3}
                  border="1px solid"
                  borderColor={cfg.is_default ? '#86EFAC' : '#E2E8F0'}
                  borderRadius="8px"
                  bg={cfg.is_default ? '#F0FDF4' : cardBg}
                >
                  <Flex justify="space-between" align="center">
                    <VStack align="start" spacing={0}>
                      <HStack>
                        <Text fontWeight={600} fontSize="13px">{cfg.label}</Text>
                        {cfg.is_default && (
                          <Badge colorScheme="green" variant="solid" fontSize="10px" borderRadius="4px">Default</Badge>
                        )}
                      </HStack>
                      <Text fontSize="11px" color="#6B7280">{cfg.email_user}</Text>
                      {cfg.from_name && (
                        <Text fontSize="11px" color="#9CA3AF">From: {cfg.from_name}</Text>
                      )}
                    </VStack>
                    <HStack spacing={1}>
                      <Tooltip label="Test SMTP connection" hasArrow>
                        <IconButton
                          icon={testingId === cfg.id ? <Spinner size="xs" /> : <Icon as={BoltIcon} boxSize={4} />}
                          size="xs" colorScheme="purple" variant="outline" borderRadius="5px"
                          onClick={() => handleTest(cfg.id)} isLoading={testingId === cfg.id}
                        />
                      </Tooltip>
                      {!cfg.is_default && (
                        <Tooltip label="Set as default" hasArrow>
                          <IconButton
                            icon={<Icon as={CheckCircleIcon} boxSize={4} />}
                            size="xs" colorScheme="green" variant="outline" borderRadius="5px"
                            onClick={() => handleSetDefault(cfg.id)}
                          />
                        </Tooltip>
                      )}
                      <Tooltip label="Delete" hasArrow>
                        <IconButton
                          icon={<Icon as={TrashIcon} boxSize={4} />}
                          size="xs" colorScheme="red" variant="outline" borderRadius="5px"
                          onClick={() => handleDelete(cfg.id)}
                        />
                      </Tooltip>
                    </HStack>
                  </Flex>
                </Box>
              ))}
            </VStack>
          )}

          <Divider mb={4} />
          <Text fontWeight={700} fontSize="12px" textTransform="uppercase"
            letterSpacing="0.05em" color="#6B7280" mb={3}>
            Add New Sender Account
          </Text>
          <Alert status="info" borderRadius="6px" mb={4} fontSize="12px" variant="left-accent">
            <AlertIcon boxSize={3} />
            <AlertDescription>
              Use a Gmail App Password (not your regular password).
              Enable 2FA → Google Account → Security → App Passwords.
            </AlertDescription>
          </Alert>
          <VStack spacing={3}>
            <FormControl isRequired>
              <FormLabel fontSize="12px" fontWeight={600} color="#374151">Label</FormLabel>
              <Input size="sm" borderRadius="6px" placeholder="e.g. Academic Office"
                value={form.label} onChange={e => setForm(p => ({ ...p, label: e.target.value }))} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="12px" fontWeight={600} color="#374151">Gmail Address</FormLabel>
              <Input size="sm" borderRadius="6px" placeholder="youroffice@gmail.com"
                value={form.email_user} onChange={e => setForm(p => ({ ...p, email_user: e.target.value }))} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="12px" fontWeight={600} color="#374151">App Password</FormLabel>
              <Input size="sm" borderRadius="6px" type="password" placeholder="xxxx xxxx xxxx xxxx"
                value={form.email_pass} onChange={e => setForm(p => ({ ...p, email_pass: e.target.value }))} />
              <FormHelperText fontSize="11px">16-character Gmail App Password</FormHelperText>
            </FormControl>
            <FormControl>
              <FormLabel fontSize="12px" fontWeight={600} color="#374151">Display Name (From:)</FormLabel>
              <Input size="sm" borderRadius="6px" placeholder="Academic Planning Office"
                value={form.from_name} onChange={e => setForm(p => ({ ...p, from_name: e.target.value }))} />
            </FormControl>
            <FormControl display="flex" alignItems="center" gap={3}>
              <FormLabel fontSize="12px" fontWeight={600} color="#374151" mb={0}>Set as Default</FormLabel>
              <Switch isChecked={form.is_default}
                onChange={e => setForm(p => ({ ...p, is_default: e.target.checked }))} />
            </FormControl>
            <Button
              leftIcon={<Icon as={PlusIcon} boxSize={4} />}
              colorScheme="blue" size="sm" w="full" borderRadius="6px"
              onClick={handleSave} isLoading={saving} loadingText="Verifying & Saving…"
            >
              Save Configuration
            </Button>
          </VStack>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
