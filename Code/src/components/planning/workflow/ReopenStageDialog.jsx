// Code/src/components/planning/workflow/ReopenStageDialog.jsx
import React, { useState, useEffect } from 'react';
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
  HStack,
  Badge,
  Box,
  Select,
} from '@chakra-ui/react';
import { ArrowPathIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';

const QUICK_REASONS = [
  'Student curriculum or elective updates',
  'Course quota, headcount, or capacity adjustments',
  'Cross-listing or department rule changes',
  'Annexure or student record corrections',
  'Other / Custom reason',
];

/**
 * Dedicated modal popup dialog for reopening planning stages across all planning pages.
 *
 * @param {object} props
 * @param {boolean} props.isOpen - Controls visibility
 * @param {() => void} props.onClose - Dismiss handler
 * @param {(reason: string) => Promise<void>|void} props.onConfirm - Submit handler with validated reason
 * @param {string} [props.stageName] - Display name of the stage (e.g., "Core Allocation & Elective Tagging")
 * @param {string} [props.stageKey] - Key of the stage (e.g., "ALLOCATION")
 * @param {boolean} [props.isLoading=false] - Loading spinner state
 * @param {number} [props.minChars=3] - Minimum required characters for reason
 */
export function ReopenStageDialog({
  isOpen,
  onClose,
  onConfirm,
  stageName = 'Planning Stage',
  stageKey,
  isLoading = false,
  minChars = 3,
}) {
  const [quickReason, setQuickReason] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (isOpen) {
      setQuickReason('');
      setReason('');
    }
  }, [isOpen]);

  const handleQuickReasonChange = (e) => {
    const val = e.target.value;
    setQuickReason(val);
    if (val && val !== 'Other / Custom reason') {
      setReason(val);
    } else if (val === 'Other / Custom reason' && QUICK_REASONS.slice(0, 4).includes(reason)) {
      setReason('');
    }
  };

  const effectiveReason = reason.trim();
  const isValid = effectiveReason.length >= minChars;

  const handleConfirm = async () => {
    if (!isValid || isLoading) return;
    await onConfirm(effectiveReason);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleConfirm();
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isLoading ? () => {} : onClose}
      isCentered
      size="md"
      closeOnOverlayClick={!isLoading}
    >
      <ModalOverlay backdropFilter="blur(4px)" bg="blackAlpha.600" />
      <ModalContent borderRadius="16px" boxShadow="2xl" overflow="hidden">
        {/* Modal Header */}
        <ModalHeader bg="gray.50" borderBottomWidth="1px" borderColor="gray.200" py={4}>
          <HStack spacing={2} align="center">
            <Box p={1.5} bg="purple.50" color="purple.600" borderRadius="md">
              <ArrowPathIcon className="h-5 w-5" />
            </Box>
            <Box flex="1">
              <Text fontSize="md" fontWeight="bold" color="gray.800">
                Reopen {stageName}
              </Text>
              {stageKey && (
                <HStack spacing={1.5} mt={0.5}>
                  <Badge colorScheme="green" variant="subtle" fontSize="10px">
                    COMPLETED
                  </Badge>
                  <Text fontSize="xs" color="gray.400">→</Text>
                  <Badge colorScheme="purple" variant="subtle" fontSize="10px">
                    REOPENED
                  </Badge>
                </HStack>
              )}
            </Box>
          </HStack>
        </ModalHeader>
        {!isLoading && <ModalCloseButton top={4} right={4} />}

        {/* Modal Body */}
        <ModalBody py={5}>
          <VStack align="stretch" spacing={4}>
            {/* Informative Stale Notice */}
            <Box
              p={3}
              bg="amber.50"
              borderWidth="1px"
              borderColor="amber.200"
              borderRadius="md"
            >
              <HStack align="flex-start" spacing={2.5}>
                <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
                <Text fontSize="xs" color="amber.900" lineHeight="tall">
                  Reopening will allow new allocations, course drops, or modifications.
                  Downstream stages will be marked as <strong>STALE</strong> so that dependent steps can be re-synchronized.
                </Text>
              </HStack>
            </Box>

            {/* Quick Reason Selector */}
            <FormControl>
              <FormLabel fontSize="xs" fontWeight="600" color="gray.600">
                Quick Reason
              </FormLabel>
              <Select
                size="sm"
                value={quickReason}
                onChange={handleQuickReasonChange}
                placeholder="Choose a common reason or type below..."
                borderRadius="md"
              >
                {QUICK_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </FormControl>

            {/* Reason Textarea */}
            <FormControl isRequired isInvalid={reason.length > 0 && !isValid}>
              <FormLabel fontSize="xs" fontWeight="600" color="gray.700">
                Reason / Justification
              </FormLabel>
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="State the reason why this planning stage is being reopened..."
                rows={4}
                borderRadius="md"
                autoFocus
                fontSize="sm"
              />
              <HStack justify="space-between" mt={1}>
                <Text fontSize="xs" color="gray.400">
                  Audit-logged. Required to track planning changes.
                </Text>
                <Text fontSize="xs" color={isValid ? 'gray.500' : 'red.500'}>
                  {reason.trim().length}/{minChars} min chars
                </Text>
              </HStack>
            </FormControl>
          </VStack>
        </ModalBody>

        {/* Modal Footer */}
        <ModalFooter bg="gray.50" borderTopWidth="1px" borderColor="gray.200" py={3} gap={3}>
          <Button variant="ghost" size="sm" onClick={onClose} isDisabled={isLoading}>
            Cancel
          </Button>
          <Button
            size="sm"
            colorScheme="purple"
            leftIcon={<ArrowPathIcon className="h-4 w-4" />}
            onClick={handleConfirm}
            isLoading={isLoading}
            isDisabled={!isValid}
          >
            Reopen Stage
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export default ReopenStageDialog;
