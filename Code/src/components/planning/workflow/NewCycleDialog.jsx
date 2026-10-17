import { Button, Checkbox, FormControl, FormLabel, Input, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalOverlay, VStack } from '@chakra-ui/react';
import { useState } from 'react';

export function NewCycleDialog({ isOpen, onClose, onCreate }) {
  const [name, setName] = useState('');
  const [academicYear, setAcademicYear] = useState('AY 2027-28');
  const [copyDefaults, setCopyDefaults] = useState(true);

  const handleCreate = () => {
    onCreate?.({ name, academic_year: academicYear, copy_defaults: copyDefaults });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>New planning cycle</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <VStack spacing={4} align="stretch">
            <FormControl>
              <FormLabel>Cycle name</FormLabel>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="AY 2027-28" />
            </FormControl>
            <FormControl>
              <FormLabel>Academic year</FormLabel>
              <Input value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} />
            </FormControl>
            <Checkbox isChecked={copyDefaults} onChange={(e) => setCopyDefaults(e.target.checked)}>
              Copy defaults from the previous cycle
            </Checkbox>
          </VStack>
        </ModalBody>
        <ModalFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button colorScheme="blue" onClick={handleCreate}>Create cycle</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
