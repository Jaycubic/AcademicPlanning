// components/communication/EmailComposerDrawer.jsx
// Right-side slide drawer for composing and sending emails.
// Keeps the student grid visible — no modal overlay blocking context.
import React from 'react';
import {
  Drawer, DrawerOverlay, DrawerContent, DrawerHeader, DrawerBody,
  DrawerFooter, DrawerCloseButton,
  Box, Flex, HStack, VStack, Text, Badge, Icon, Button, Select,
  Input, Textarea, FormControl, FormLabel, Alert, AlertIcon,
  AlertDescription, Spinner, Divider,
} from '@chakra-ui/react';
import { EnvelopeIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import StudentHistoryPanel from './StudentHistoryPanel';

function Field({ label, required, children }) {
  return (
    <FormControl isRequired={required}>
      <FormLabel
        fontSize="11px"
        fontWeight={700}
        textTransform="uppercase"
        letterSpacing="0.05em"
        color="#6B7280"
        mb={1}
      >
        {label}
      </FormLabel>
      {children}
    </FormControl>
  );
}

export default function EmailComposerDrawer({
  isOpen,
  onClose,
  selectedRow,
  studentHistory,
  historyLoading,
  messageTypes,
  emailConfigs,
  emailForm,
  onFormChange,
  onMessageTypeChange,
  sending,
  onSend,
}) {
  if (!selectedRow) return null;

  const hasSF     = !!selectedRow.shortfall_comment;
  const cgpa      = parseFloat(selectedRow.cgpa);
  const cgpaColor = isNaN(cgpa) ? '#6B7280' : cgpa < 5 ? '#DC2626' : cgpa < 6.5 ? '#D97706' : '#16A34A';

  return (
    <Drawer isOpen={isOpen} onClose={onClose} placement="right" size="lg">
      <DrawerOverlay bg="rgba(0,0,0,0.25)" backdropFilter="blur(2px)" />
      <DrawerContent borderLeft="1px solid #E2E8F0">
        {/* Header */}
        <DrawerHeader
          borderBottom="1px solid #E2E8F0"
          pb={3}
          pt={4}
          bg="white"
        >
          <HStack spacing={2} mb={1}>
            <Box p={1} bg="#EFF6FF" borderRadius="6px">
              <Icon as={EnvelopeIcon} boxSize={4} color="#2563EB" />
            </Box>
            <Text fontSize="15px" fontWeight={700} color="#111827">Compose Email</Text>
          </HStack>
          <DrawerCloseButton top={4} right={4} />

          {/* Student summary strip */}
          <Box
            mt={2}
            p={3}
            bg="#F8FAFC"
            border="1px solid #E2E8F0"
            borderRadius="8px"
          >
            <Flex justify="space-between" align="flex-start">
              <Box>
                <Text fontSize="14px" fontWeight={700} color="#111827">{selectedRow.student_name}</Text>
                <HStack spacing={2} mt={1} flexWrap="wrap">
                  <Text fontSize="11px" color="#6B7280" fontFamily="mono">{selectedRow.student_id}</Text>
                  <Badge colorScheme="purple" variant="subtle" fontSize="10px" borderRadius="4px">
                    {selectedRow.batch}
                  </Badge>
                  {selectedRow.comm_total > 0 && (
                    <Badge colorScheme="blue" variant="solid" fontSize="10px" borderRadius="4px">
                      {selectedRow.comm_total} prior email{selectedRow.comm_total > 1 ? 's' : ''}
                    </Badge>
                  )}
                </HStack>
              </Box>
              <Box textAlign="right">
                <Text fontSize="18px" fontWeight={800} color={cgpaColor} lineHeight={1}>
                  {selectedRow.cgpa || '—'}
                </Text>
                <Text fontSize="10px" color="#9CA3AF">CGPA</Text>
              </Box>
            </Flex>

            {hasSF && (
              <HStack mt={2} spacing={1} align="flex-start"
                p={2} bg="#FFF7ED" borderRadius="6px" border="1px solid #FED7AA">
                <Icon as={ExclamationTriangleIcon} boxSize={3} color="#EA580C" mt="1px" flexShrink={0} />
                <Text fontSize="11px" color="#9A3412" lineHeight={1.4}>
                  {selectedRow.shortfall_comment?.slice(0, 120)}
                  {selectedRow.shortfall_comment?.length > 120 ? '…' : ''}
                </Text>
              </HStack>
            )}

            {selectedRow.major && (
              <HStack mt={2} spacing={2}>
                <Text fontSize="11px" color="#6B7280">Major:</Text>
                <Text fontSize="11px" color="#374151" fontWeight={500}>{selectedRow.major}</Text>
              </HStack>
            )}
          </Box>
        </DrawerHeader>

        <DrawerBody pt={4} pb={2} overflowY="auto">
          {/* History */}
          {historyLoading
            ? <HStack mb={4}><Spinner size="sm" color="#3B82F6" />
                <Text fontSize="13px" color="#6B7280">Loading history…</Text></HStack>
            : studentHistory && (
                <StudentHistoryPanel history={studentHistory.byType} logs={studentHistory.logs} />
              )
          }

          <VStack spacing={4} align="stretch">
            {/* Sender account */}
            {emailConfigs.length > 1 && (
              <Field label="Sender Account">
                <Select
                  size="sm" borderRadius="6px" fontSize="13px"
                  value={emailForm.emailConfigId}
                  onChange={e => onFormChange({ emailConfigId: e.target.value })}
                  border="1px solid #CBD5E1"
                >
                  {emailConfigs.filter(c => c.is_active).map(c => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.email_user}){c.is_default ? ' ✓' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            {/* Message type */}
            <Field label="Message Type" required>
              <Select
                size="sm" borderRadius="6px" fontSize="13px"
                value={emailForm.messageTypeCode}
                onChange={e => onMessageTypeChange(e.target.value)}
                placeholder="— select message type —"
                border="1px solid #CBD5E1"
              >
                {messageTypes.map(mt => (
                  <option key={mt.code} value={mt.code}>{mt.label} ({mt.code})</option>
                ))}
              </Select>
            </Field>

            {/* Recipient */}
            <Field label="Recipient Email" required>
              <Input
                size="sm" borderRadius="6px" type="email" fontSize="13px"
                placeholder="student@example.com"
                value={emailForm.recipientEmail}
                onChange={e => onFormChange({ recipientEmail: e.target.value })}
                border="1px solid #CBD5E1"
              />
            </Field>

            {emailForm.messageTypeCode && (
              <>
                {hasSF && (
                  <Alert status="info" borderRadius="6px" fontSize="12px" py={2} variant="left-accent">
                    <AlertIcon boxSize={3} />
                    <AlertDescription>Shortfall details auto-injected into the body.</AlertDescription>
                  </Alert>
                )}

                {/* Subject */}
                <Field label="Subject" required>
                  <Input
                    size="sm" borderRadius="6px" fontSize="13px"
                    value={emailForm.subject}
                    onChange={e => onFormChange({ subject: e.target.value })}
                    border="1px solid #CBD5E1"
                  />
                </Field>

                {/* Body */}
                <Field label="Message Body" required>
                  <Textarea
                    size="sm" borderRadius="6px" rows={18}
                    fontFamily="'JetBrains Mono', 'Fira Code', monospace"
                    fontSize="12px"
                    lineHeight={1.6}
                    value={emailForm.body}
                    onChange={e => onFormChange({ body: e.target.value })}
                    border="1px solid #CBD5E1"
                    _focus={{ borderColor: '#3B82F6', boxShadow: '0 0 0 2px #BFDBFE' }}
                    resize="vertical"
                  />
                </Field>
              </>
            )}
          </VStack>
        </DrawerBody>

        <DrawerFooter borderTop="1px solid #E2E8F0" gap={2}>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            borderRadius="6px"
            color="#6B7280"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            colorScheme="blue"
            borderRadius="6px"
            leftIcon={<Icon as={EnvelopeIcon} boxSize={4} />}
            onClick={onSend}
            isLoading={sending}
            loadingText="Sending…"
            isDisabled={!emailForm.messageTypeCode || !emailForm.recipientEmail || !emailForm.subject}
            flex={1}
          >
            Send Email
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
