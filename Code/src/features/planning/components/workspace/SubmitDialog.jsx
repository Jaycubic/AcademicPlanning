// src/components/planning/workspace/SubmitDialog.jsx
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalCloseButton,
  Button, VStack, Text, Textarea, Checkbox, Alert, AlertIcon, Spinner, HStack,
} from '@chakra-ui/react';
import { useState, useEffect } from 'react';
import { workflowService } from '../../../../services/planning/workflowService';
import { FindingsList } from '../../../../components/planning/FindingsList';
import { useNavigate } from 'react-router-dom';

/**
 * Submit dialog — checks findings, allows optional note, prevents submit on ERRORs.
 */
export function SubmitDialog({ isOpen, onClose, cycleId, departmentId, onSubmit, isSubmitting }) {
  const [findings, setFindings] = useState(null);
  const [isFetching, setIsFetching] = useState(false);
  const [note, setNote] = useState('');
  const [tbdAck, setTbdAck] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen || !cycleId || !departmentId) return;
    setIsFetching(true);
    workflowService.findings(cycleId, departmentId)
      .then((res) => {
        const payload = res?.data ?? res;
        const list = Array.isArray(payload) ? payload : (payload?.findings ?? []);
        setFindings(list);
      })
      .catch(() => setFindings([]))
      .finally(() => setIsFetching(false));
  }, [isOpen, cycleId, departmentId]);

  const findingsList = Array.isArray(findings) ? findings : (findings?.findings ?? []);
  const errors = findingsList.filter((f) => f.severity === 'ERROR');
  const warns = findingsList.filter((f) => f.severity !== 'ERROR');
  const hasTbd = warns.some((f) => f.rule === 'V012');
  const canSubmit = !isFetching && errors.length === 0 && (!hasTbd || tbdAck);

  function handleNavigate(finding) {
    onClose();
    navigate(`/planning/grid?cycle=${cycleId}&offering=${finding.offering_id ?? ''}`);
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Submit department plan for review</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <VStack align="stretch" spacing={4}>
            {isFetching && (
              <HStack><Spinner size="sm" /><Text fontSize="sm">Checking findings…</Text></HStack>
            )}
            {findings && (
              <FindingsList
                findings={findings}
                onNavigate={handleNavigate}
              />
            )}
            {errors.length > 0 && (
              <Alert status="error" borderRadius="md">
                <AlertIcon />
                <Text fontSize="sm">Fix {errors.length} error(s) to submit.</Text>
              </Alert>
            )}
            {hasTbd && errors.length === 0 && (
              <Checkbox
                isChecked={tbdAck}
                onChange={(e) => setTbdAck(e.target.checked)}
                fontSize="sm"
              >
                I understand {warns.filter((f) => f.rule === 'V012').length} sections are still TBD
              </Checkbox>
            )}
            <Textarea
              placeholder="Optional note to the Dean…"
              size="sm"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </VStack>
        </ModalBody>
        <ModalFooter gap={2}>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            colorScheme="blue"
            isDisabled={!canSubmit}
            isLoading={isSubmitting}
            onClick={() => onSubmit(note)}
          >
            Submit
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
