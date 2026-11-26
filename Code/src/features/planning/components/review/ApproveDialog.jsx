// src/components/planning/review/ApproveDialog.jsx
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalCloseButton,
  Button, VStack, Text, Textarea, Checkbox, Alert, AlertIcon, Spinner, HStack,
} from '@chakra-ui/react';
import { useState, useEffect } from 'react';
import { workflowService } from '../../../../services/planning/workflowService';
import { FindingsList } from '../../../../components/planning/FindingsList';
import { useNavigate } from 'react-router-dom';

/**
 * Approve dialog — checks findings first; blocks on ERRORs unless admin forces.
 */
export function ApproveDialog({
  isOpen, onClose, cycleId, departmentId, departmentName, isAdmin,
  onApprove, isLoading, nextDepartment, onReviewNext,
}) {
  const [findings, setFindings] = useState(null);
  const [isFetching, setIsFetching] = useState(false);
  const [note, setNote] = useState('');
  const [forceApprove, setForceApprove] = useState(false);
  const [forceReason, setForceReason] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen || !cycleId || !departmentId) return;
    setIsFetching(true);
    setFindings(null);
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
  const hasErrors = errors.length > 0;
  const canApprove = !isFetching && (!hasErrors || (isAdmin && forceApprove && forceReason.trim().length >= 10));

  function handleClose() {
    setNote('');
    setForceApprove(false);
    setForceReason('');
    onClose();
  }

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size="lg">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Approve plan{departmentName ? ` — ${departmentName}` : ''}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <VStack align="stretch" spacing={4}>
            {isFetching && (
              <HStack><Spinner size="sm" /><Text fontSize="sm">Checking findings…</Text></HStack>
            )}
            {findings && findings.length > 0 && (
              <FindingsList findings={findings} />
            )}
            {hasErrors && !isAdmin && (
              <Alert status="error" borderRadius="md">
                <AlertIcon />
                <Text fontSize="sm">This plan has {errors.length} error(s). Ask the HOD to fix them before approving.</Text>
              </Alert>
            )}
            {hasErrors && isAdmin && (
              <VStack align="stretch" spacing={2}>
                <Alert status="warning" borderRadius="md">
                  <AlertIcon />
                  <Text fontSize="sm">This plan has {errors.length} error(s).</Text>
                </Alert>
                <Checkbox
                  isChecked={forceApprove}
                  onChange={(e) => setForceApprove(e.target.checked)}
                  fontSize="sm"
                  colorScheme="red"
                >
                  Force approve despite errors (admin)
                </Checkbox>
                {forceApprove && (
                  <Textarea
                    placeholder="Reason for force approval (min 10 chars)…"
                    size="sm"
                    rows={2}
                    value={forceReason}
                    onChange={(e) => setForceReason(e.target.value)}
                  />
                )}
              </VStack>
            )}
            <Textarea
              placeholder="Optional note…"
              size="sm"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </VStack>
        </ModalBody>
        <ModalFooter gap={2}>
          <Button variant="ghost" onClick={handleClose}>Cancel</Button>
          {nextDepartment && (
            <Button variant="outline" size="sm" onClick={onReviewNext}>
              Review next awaiting →
            </Button>
          )}
          <Button
            colorScheme="green"
            isDisabled={!canApprove}
            isLoading={isLoading}
            onClick={() => onApprove({ note, force: forceApprove && hasErrors, forceReason })}
          >
            Approve
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
