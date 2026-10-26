// Code/src/components/planning/workflow/ReasonDialog.jsx
import { useState, useEffect } from 'react';
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalFooter,
  ModalBody,
  ModalCloseButton,
  Button,
  FormControl,
  FormLabel,
  Textarea,
  Text,
  VStack,
} from '@chakra-ui/react';

/**
 * Reusable dialog requiring an explanation/reason for critical actions
 * (e.g. stage reopen, course drop, capacity force-allocation).
 */
export function ReasonDialog({
  isOpen,
  onClose,
  onConfirm,
  title = 'Reason Required',
  description,
  placeholder = 'Provide a reason for this action...',
  confirmLabel = 'Confirm',
  confirmColorScheme = 'blue',
  isLoading = false,
  minChars = 3,
  reasonReadOnly = false,
  reasonValue = '',
  reasonHelpText,
  canConfirm = true,
  children,
}) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (isOpen) {
      setReason('');
    }
  }, [isOpen, reasonValue]);

  const isValid = reasonReadOnly
    ? Boolean(reasonValue.trim())
    : reason.trim().length >= minChars;

  const handleConfirm = async () => {
    if (!isValid || !canConfirm || isLoading) return;
    await onConfirm(reasonReadOnly ? reasonValue.trim() : reason.trim());
  };

  return (
    <Modal isOpen={isOpen} onClose={isLoading ? () => {} : onClose} isCentered size="md">
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent borderRadius="16px" boxShadow="xl">
        <ModalHeader fontSize="lg" fontWeight="bold">
          {title}
        </ModalHeader>
        {!isLoading && <ModalCloseButton />}
        <ModalBody>
          <VStack align="stretch" spacing={4}>
            {description && (
              <Text fontSize="sm" color="gray.600">
                {description}
              </Text>
            )}
            {children}
            <FormControl isRequired>
              <FormLabel fontSize="sm" fontWeight="600" color="gray.700">
                Reason / Justification
              </FormLabel>
              <Textarea
                value={reasonReadOnly ? reasonValue : reason}
                onChange={e => setReason(e.target.value)}
                placeholder={placeholder}
                rows={4}
                borderRadius="md"
                autoFocus={!children}
                isReadOnly={reasonReadOnly}
              />
              <Text fontSize="xs" color="gray.400" mt={1}>
                {reasonHelpText || `Audit-logged. Minimum ${minChars} characters required.`}
              </Text>
            </FormControl>
          </VStack>
        </ModalBody>

        <ModalFooter gap={3}>
          <Button variant="ghost" onClick={onClose} isDisabled={isLoading}>
            Cancel
          </Button>
          <Button
            colorScheme={confirmColorScheme}
            onClick={handleConfirm}
            isLoading={isLoading}
            isDisabled={!isValid || !canConfirm}
          >
            {confirmLabel}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
