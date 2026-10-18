import {
  Alert,
  AlertIcon,
  Button,
  FormControl,
  FormLabel,
  FormHelperText,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Select,
  VStack,
} from '@chakra-ui/react';
import PropTypes from 'prop-types';
import { useState } from 'react';

function nextAcademicYear() {
  const startYear = new Date().getFullYear() + 1;
  return `AY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

export function NewCycleDialog({ isOpen, onClose, onCreate, cycles = [] }) {
  const [academicYear, setAcademicYear] = useState(nextAcademicYear);
  const [annexureAcademicYear, setAnnexureAcademicYear] = useState(nextAcademicYear);
  const [priorCycleId, setPriorCycleId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const handleCreate = async () => {
    const year = academicYear.trim();
    const annexureYear = annexureAcademicYear.trim();
    if (!year || !annexureYear) {
      setError('Enter both the planning year and the Annexure year.');
      return;
    }

    setIsSaving(true);
    setError('');
    try {
      await onCreate?.({
        academic_year: year,
        annexure_academic_year: annexureYear,
        prior_cycle_id: priorCycleId ? Number(priorCycleId) : null,
        workflow_version: 2,
      });
    } catch (createError) {
      setError(createError.message || 'Unable to create the planning cycle.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={isSaving ? () => {} : onClose} isCentered>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>New planning cycle</ModalHeader>
        <ModalCloseButton isDisabled={isSaving} />
        <ModalBody>
          <VStack spacing={4} align="stretch">
            <FormControl>
              <FormLabel>Planning academic year</FormLabel>
              <Input
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="AY 2027-28"
              />
            </FormControl>
            <FormControl>
              <FormLabel>Annexure academic year</FormLabel>
              <Input
                value={annexureAcademicYear}
                onChange={(e) => setAnnexureAcademicYear(e.target.value)}
                placeholder="AY 2026-27"
              />
              <FormHelperText>
                Select the year containing the student and course records for this plan.
              </FormHelperText>
            </FormControl>
            <FormControl>
              <FormLabel>Prior planning cycle</FormLabel>
              <Select
                value={priorCycleId}
                onChange={(e) => setPriorCycleId(e.target.value)}
                placeholder="Automatically choose when available"
              >
                {cycles.map((cycle) => (
                  <option key={cycle.id} value={cycle.id}>
                    {cycle.academic_year}
                  </option>
                ))}
              </Select>
              <FormHelperText>
                The cycle is created with the V2 workflow and its nine planning stages.
              </FormHelperText>
            </FormControl>
            {error && (
              <Alert status="error" borderRadius="md">
                <AlertIcon />
                {error}
              </Alert>
            )}
          </VStack>
        </ModalBody>
        <ModalFooter>
          <Button variant="ghost" onClick={onClose} isDisabled={isSaving}>Cancel</Button>
          <Button colorScheme="blue" onClick={handleCreate} isLoading={isSaving}>
            Create cycle
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

NewCycleDialog.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onCreate: PropTypes.func.isRequired,
  cycles: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    academic_year: PropTypes.string,
  })),
};
