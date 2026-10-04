// src/components/planning/workspace/BulkAssignModal.jsx
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalCloseButton,
  Button, VStack, HStack, Text, Select, Radio, RadioGroup, Stack,
  Alert, AlertIcon, Tag, Box,
} from '@chakra-ui/react';
import { useState } from 'react';
import { facultyService } from '../../../services/planning/facultyService';
import { FacultyPicker } from './FacultyPicker';

/**
 * Bulk assign modal for selected sections.
 */
export function BulkAssignModal({
  isOpen, onClose, selectedRows = [], cycleId, departmentId, feedbackMap, scope, onDone,
}) {
  const [mode, setMode] = useState('fill_empty');
  const [selectedFaculty, setSelectedFaculty] = useState(null);
  const [markTBD, setMarkTBD] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [showPicker, setShowPicker] = useState(false);

  const alreadyAssigned = selectedRows.filter((r) => r.pf_name && mode === 'fill_empty').length;
  const toProcess = mode === 'fill_empty' ? selectedRows.length - alreadyAssigned : selectedRows.length;

  async function handleSubmit() {
    if (!selectedFaculty && !markTBD) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const body = {
        section_pks: selectedRows.map((r) => r.section_pk),
        mode,
        primary: markTBD ? { is_tbd: true } : { faculty_id: selectedFaculty?.faculty_id, employment_type: selectedFaculty?.employment_type },
        cycle_id: cycleId,
      };
      const res = await facultyService.bulkAssign(body);
      setResult(res?.data ?? res);
    } catch (err) {
      setError(err?.message ?? 'Failed to assign');
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleClose() {
    if (result) onDone?.();
    onClose();
    setResult(null);
    setError(null);
    setSelectedFaculty(null);
    setMarkTBD(false);
    setShowPicker(false);
  }

  const SKIP_REASON_LABELS = {
    ALREADY_ASSIGNED: 'Already assigned',
    OUT_OF_SCOPE: 'Out of scope',
    SF_CREDITS_TOO_LARGE: 'SF credits too large',
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size="lg">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Bulk assign faculty</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          {result ? (
            <VStack align="stretch" spacing={3}>
              <Alert status="success" borderRadius="md">
                <AlertIcon />
                <Text fontSize="sm">
                  Updated {result.updated ?? 0} sections.
                  {result.skipped?.length > 0 && ` ${result.skipped.length} skipped.`}
                </Text>
              </Alert>
              {result.skipped?.length > 0 && (
                <VStack align="stretch" spacing={1} maxH="200px" overflowY="auto">
                  {result.skipped.map((s, i) => (
                    <HStack key={i} justify="space-between" fontSize="xs" px={2} py={1} bg="gray.50" borderRadius="md">
                      <Text>Section {s.section_pk}</Text>
                      <Tag size="sm" colorScheme="orange">{SKIP_REASON_LABELS[s.reason] ?? s.reason}</Tag>
                    </HStack>
                  ))}
                </VStack>
              )}
            </VStack>
          ) : (
            <VStack align="stretch" spacing={4}>
              <Text fontSize="sm" color="gray.600">
                {selectedRows.length} sections selected
                {mode === 'fill_empty' && ` · ${alreadyAssigned} already assigned will be skipped`}
              </Text>

              <RadioGroup value={mode} onChange={setMode}>
                <Stack direction="row" spacing={4}>
                  <Radio value="fill_empty" size="sm">Fill empty only</Radio>
                  <Radio value="overwrite" size="sm">Overwrite all</Radio>
                </Stack>
              </RadioGroup>

              <Box>
                <Text fontSize="sm" fontWeight="medium" mb={2}>Primary faculty</Text>
                {showPicker ? (
                  <FacultyPicker
                    role="PRIMARY"
                    departmentId={departmentId}
                    cycleId={cycleId}
                    feedbackMap={feedbackMap}
                    isAdmin={scope?.is_admin}
                    onSelect={(f) => {
                      if (f?.is_tbd) { setMarkTBD(true); setSelectedFaculty(null); }
                      else { setSelectedFaculty(f); setMarkTBD(false); }
                      setShowPicker(false);
                    }}
                    onClose={() => setShowPicker(false)}
                  />
                ) : (
                  <HStack>
                    <Button size="sm" variant="outline" onClick={() => setShowPicker(true)}>
                      {selectedFaculty ? selectedFaculty.name || 'Selected' : markTBD ? 'TBD' : 'Choose faculty…'}
                    </Button>
                    {(selectedFaculty || markTBD) && (
                      <Button size="xs" variant="ghost" colorScheme="red" onClick={() => { setSelectedFaculty(null); setMarkTBD(false); }}>
                        Clear
                      </Button>
                    )}
                  </HStack>
                )}
              </Box>

              {error && (
                <Alert status="error" borderRadius="md">
                  <AlertIcon />
                  <Text fontSize="sm">{error}</Text>
                </Alert>
              )}
            </VStack>
          )}
        </ModalBody>
        <ModalFooter gap={2}>
          <Button variant="ghost" onClick={handleClose}>
            {result ? 'Close' : 'Cancel'}
          </Button>
          {!result && (
            <Button
              colorScheme="blue"
              isLoading={isSubmitting}
              isDisabled={!selectedFaculty && !markTBD}
              onClick={handleSubmit}
            >
              Assign to {toProcess} section{toProcess !== 1 ? 's' : ''}
            </Button>
          )}
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
