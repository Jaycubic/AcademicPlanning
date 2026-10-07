// Code/src/components/planning/console/MapNameDialog.jsx
import React, { useState, useEffect } from 'react';
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalCloseButton,
  Button,
  FormControl,
  FormLabel,
  Select,
  Text,
  Badge,
  Box,
  useToast,
} from '@chakra-ui/react';
import { lookupService } from '../../../services/planning/lookupService';
import { ownershipService } from '../../../services/planning/ownershipService';

export function MapNameDialog({ isOpen, onClose, unmapped, onMapped }) {
  const toast = useToast();
  const [options, setOptions] = useState([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [selectedTargetId, setSelectedTargetId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const kind = unmapped?.kind || 'DEPARTMENT';
  const rawText = unmapped?.text || '';

  useEffect(() => {
    if (!isOpen) {
      setSelectedTargetId('');
      return;
    }

    let isMounted = true;
    setLoadingOptions(true);

    const loader = kind === 'DEPARTMENT'
      ? lookupService.departments()
      : lookupService.areas();

    loader
      .then((items) => {
        if (!isMounted) return;
        const sorted = (items || []).slice().sort((a, b) => a.name.localeCompare(b.name));
        setOptions(sorted);
      })
      .catch((err) => {
        console.error('Failed to load master options:', err);
      })
      .finally(() => {
        if (isMounted) setLoadingOptions(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, kind]);

  async function handleSave() {
    if (!selectedTargetId) {
      toast({
        status: 'warning',
        title: 'Please select a target master',
        duration: 3000,
      });
      return;
    }

    setIsSubmitting(true);
    try {
      await ownershipService.createAlias({
        kind,
        raw_text: rawText,
        target_id: Number(selectedTargetId),
      });

      const selectedOption = options.find((o) => String(o.id) === String(selectedTargetId));
      const targetName = selectedOption?.name || `#${selectedTargetId}`;

      toast({
        status: 'success',
        title: 'Mapping Saved',
        description: `Mapped "${rawText}" to "${targetName}". All matching courses updated.`,
        duration: 4000,
      });

      if (onMapped) onMapped();
      onClose();
    } catch (err) {
      toast({
        status: 'error',
        title: 'Failed to save mapping',
        description: err.message || 'Server error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered size="md">
      <ModalOverlay />
      <ModalContent borderRadius="12px">
        <ModalHeader fontSize="md" pb={2}>
          Map Annexure Name to Master
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <Box mb={4} p={3} bg="gray.50" borderRadius="8px" border="1px solid" borderColor="gray.200">
            <Text fontSize="xs" color="gray.500" mb={1} textTransform="uppercase" fontWeight="bold">
              Unmapped Annexure Text
            </Text>
            <Box display="flex" alignItems="center" gap={2}>
              <Badge colorScheme={kind === 'DEPARTMENT' ? 'purple' : 'teal'}>
                {kind}
              </Badge>
              <Text fontWeight="semibold" fontSize="sm">
                "{rawText}"
              </Text>
            </Box>
          </Box>

          <FormControl isRequired>
            <FormLabel fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.600">
              Select Matching Master {kind === 'DEPARTMENT' ? 'Department' : 'Area'}
            </FormLabel>
            <Select
              placeholder={loadingOptions ? 'Loading masters...' : `Select ${kind.toLowerCase()}...`}
              value={selectedTargetId}
              onChange={(e) => setSelectedTargetId(e.target.value)}
              isDisabled={loadingOptions}
              fontSize="sm"
            >
              {options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </Select>
            <Text fontSize="xs" color="gray.500" mt={2}>
              Creating this alias will automatically resolve all courses that use this Annexure text.
            </Text>
          </FormControl>
        </ModalBody>

        <ModalFooter gap={2}>
          <Button variant="ghost" size="sm" onClick={onClose} isDisabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            colorScheme="blue"
            size="sm"
            onClick={handleSave}
            isLoading={isSubmitting}
            isDisabled={!selectedTargetId}
          >
            Save Mapping
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
