// components/communication/EmailComposerModal.jsx
// Replaces EmailComposerDrawer — uses Modal for focused micro-task UX.
// Matches Salesforce compose patterns: focused, no overlay fatigue.
import React from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter,
  ModalCloseButton, Box, Flex, HStack, VStack, Text, Badge, Icon,
  Button, Select, Input, Textarea, FormControl, FormLabel,
  Alert, AlertIcon, AlertDescription, Avatar, Spinner, Divider,
} from '@chakra-ui/react';
import { EnvelopeIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import StudentHistoryPanel from './StudentHistoryPanel';
import { communicationService } from '../../services/communicationService';

function Field({ label, required, children }) {
  return (
    <FormControl isRequired={required}>
      <FormLabel fontSize="11px" fontWeight={700} textTransform="uppercase"
        letterSpacing="0.05em" color="#6B7280" mb={1}>
        {label}
      </FormLabel>
      {children}
    </FormControl>
  );
}

export default function EmailComposerModal({
  isOpen, onClose,
  selectedRow, studentHistory, historyLoading,
  messageTypes, emailConfigs,
  emailForm, onFormChange, onMessageTypeChange,
  sending, onSend,
}) {
  if (!selectedRow) return null;

  const hasSF      = !!selectedRow.shortfall_comment;
  const cgpa       = parseFloat(selectedRow.cgpa);
  const cgpaColor  = isNaN(cgpa) ? '#6B7280' : cgpa < 5 ? '#DC2626' : cgpa < 6.5 ? '#D97706' : '#16A34A';
  const photoUrl   = communicationService.getStudentPhotoUrl(selectedRow.student_id);

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="2xl" scrollBehavior="inside"
      motionPreset="slideInBottom" isCentered>
      <ModalOverlay bg="rgba(0,0,0,0.3)" backdropFilter="blur(3px)" />
      <ModalContent borderRadius="10px" overflow="hidden">

        {/* Header */}
        <ModalHeader p={0}>
          <Box bg="linear-gradient(135deg, #1E3A5F 0%, #2563EB 100%)"
            bgGradient="linear(135deg, #1E3A5F, #2563EB)" px={5} py={4}>
            <Flex align="center" gap={3}>
              <Avatar size="md" name={selectedRow.student_name} src={photoUrl}
                border="2px solid rgba(255,255,255,0.3)" />
              <Box flex={1} minW={0}>
                <Text fontSize="16px" fontWeight={800} color="white" isTruncated>
                  {selectedRow.student_name}
                </Text>
                <HStack spacing={2} mt={1} flexWrap="wrap">
                  <Text fontSize="11px" color="rgba(255,255,255,0.7)" fontFamily="mono">
                    {selectedRow.student_id}
                  </Text>
                  <Badge bg="rgba(255,255,255,0.2)" color="white" borderRadius="4px"
                    fontSize="10px" px={2}>{selectedRow.batch}</Badge>
                  {selectedRow.comm_total > 0 && (
                    <Badge bg="rgba(255,255,255,0.15)" color="white" borderRadius="4px"
                      fontSize="10px" px={2}>
                      {selectedRow.comm_total} prior email{selectedRow.comm_total > 1 ? 's' : ''}
                    </Badge>
                  )}
                </HStack>
              </Box>
              <Box textAlign="right" flexShrink={0}>
                <Text fontSize="24px" fontWeight={900} color={cgpa < 5 ? '#FCA5A5' : '#86EFAC'} lineHeight={1}>
                  {selectedRow.cgpa || '—'}
                </Text>
                <Text fontSize="10px" color="rgba(255,255,255,0.6)" textTransform="uppercase">CGPA</Text>
              </Box>
            </Flex>
            {hasSF && (
              <HStack mt={3} spacing={2} p={3} bg="rgba(0,0,0,0.2)" borderRadius="6px"
                align="flex-start">
                <Icon as={ExclamationTriangleIcon} boxSize={4} color="#FCA5A5" flexShrink={0} mt="1px" />
                <Text fontSize="11px" color="rgba(255,255,255,0.85)" lineHeight={1.5}>
                  <Text as="span" fontWeight={700}>Shortfall: </Text>
                  {selectedRow.shortfall_comment?.slice(0, 140)}
                  {selectedRow.shortfall_comment?.length > 140 ? '…' : ''}
                </Text>
              </HStack>
            )}
          </Box>
        </ModalHeader>
        <ModalCloseButton color="white" top={3} right={3} />

        <ModalBody pt={4} pb={2}>
          {/* History strip */}
          {historyLoading
            ? <HStack mb={4}><Spinner size="sm" color="#3B82F6" />
                <Text fontSize="13px" color="#6B7280">Loading communication history…</Text></HStack>
            : studentHistory && (
                <Box mb={4}>
                  <StudentHistoryPanel history={studentHistory.byType} logs={studentHistory.logs} />
                </Box>
              )
          }

          <Divider mb={4} />

          <VStack spacing={4} align="stretch">
            {/* Sender */}
            {emailConfigs.length > 1 && (
              <Field label="Sender Account">
                <Select size="sm" borderRadius="6px" fontSize="13px"
                  value={emailForm.emailConfigId}
                  onChange={e => onFormChange({ emailConfigId: e.target.value })}
                  border="1px solid #CBD5E1">
                  {emailConfigs.filter(c => c.is_active).map(c => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.email_user}){c.is_default ? ' ★' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            {/* Message type — triggers template auto-fill */}
            <Field label="Message Type" required>
              <Select size="sm" borderRadius="6px" fontSize="13px"
                value={emailForm.messageTypeCode}
                onChange={e => onMessageTypeChange(e.target.value)}
                placeholder="— select message type to load template —"
                border="1px solid #CBD5E1">
                {messageTypes.map(mt => (
                  <option key={mt.code} value={mt.code}>{mt.label} ({mt.code})</option>
                ))}
              </Select>
            </Field>

            {/* Recipient */}
            <Field label="Recipient Email Address" required>
              <Input size="sm" borderRadius="6px" type="email" fontSize="13px"
                placeholder="student@example.com"
                value={emailForm.recipientEmail}
                onChange={e => onFormChange({ recipientEmail: e.target.value })}
                border="1px solid #CBD5E1" />
            </Field>

            {emailForm.messageTypeCode && (
              <>
                {hasSF && (
                  <Alert status="info" borderRadius="6px" fontSize="12px" py={2} variant="left-accent">
                    <AlertIcon boxSize={3} />
                    <AlertDescription>
                      Shortfall details will be auto-injected into the body from the template.
                    </AlertDescription>
                  </Alert>
                )}

                <Field label="Email Subject" required>
                  <Input size="sm" borderRadius="6px" fontSize="13px"
                    value={emailForm.subject}
                    onChange={e => onFormChange({ subject: e.target.value })}
                    border="1px solid #CBD5E1" />
                </Field>

                <Field label="Message Body" required>
                  <Textarea size="sm" borderRadius="6px" rows={14}
                    fontFamily="'JetBrains Mono', 'Fira Code', monospace"
                    fontSize="12px" lineHeight={1.6}
                    value={emailForm.body}
                    onChange={e => onFormChange({ body: e.target.value })}
                    border="1px solid #CBD5E1"
                    _focus={{ borderColor: '#3B82F6', boxShadow: '0 0 0 2px #BFDBFE' }}
                    resize="vertical" />
                </Field>
              </>
            )}
          </VStack>
        </ModalBody>

        <ModalFooter borderTop="1px solid #E2E8F0" gap={2}>
          <Button variant="ghost" size="sm" onClick={onClose} borderRadius="6px" color="#6B7280">
            Cancel
          </Button>
          <Button size="sm" colorScheme="blue" borderRadius="6px"
            leftIcon={<Icon as={EnvelopeIcon} boxSize={4} />}
            onClick={onSend} isLoading={sending} loadingText="Sending…"
            isDisabled={!emailForm.messageTypeCode || !emailForm.recipientEmail || !emailForm.subject}
            flex={1} fontWeight={700}>
            Send Email
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
