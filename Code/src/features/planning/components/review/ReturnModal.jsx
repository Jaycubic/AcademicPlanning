// src/components/planning/review/ReturnModal.jsx
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalCloseButton,
  Button, VStack, Textarea, Text, HStack, Tag, FormControl, FormLabel, FormHelperText,
} from '@chakra-ui/react';
import { useState } from 'react';

const QUICK_INSERTS = [
  'Assign faculty for TBD sections',
  'Fix credit split',
  'Add remark for visiting faculty',
];

/**
 * Return-to-HOD modal — requires a note of at least 10 characters.
 */
export function ReturnModal({ isOpen, onClose, onReturn, isLoading, departmentName }) {
  const [note, setNote] = useState('');
  const minLen = 10;
  const isValid = note.trim().length >= minLen;

  function handleClose() {
    setNote('');
    onClose();
  }

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size="md">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Return plan to HOD{departmentName ? ` — ${departmentName}` : ''}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <VStack align="stretch" spacing={3}>
            <Text fontSize="sm" color="gray.600">
              Provide a note explaining what needs to be fixed before resubmitting.
            </Text>

            {/* Quick-insert chips */}
            <HStack wrap="wrap" spacing={2}>
              {QUICK_INSERTS.map((q) => (
                <Tag
                  key={q}
                  size="sm"
                  colorScheme="blue"
                  variant="outline"
                  cursor="pointer"
                  onClick={() => setNote((n) => n ? `${n}. ${q}` : q)}
                >
                  + {q}
                </Tag>
              ))}
            </HStack>

            <FormControl isRequired isInvalid={note.length > 0 && !isValid}>
              <FormLabel fontSize="sm">Return note</FormLabel>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Explain what needs to be corrected…"
                rows={4}
                size="sm"
                autoFocus
              />
              <FormHelperText>
                {note.trim().length}/{minLen} minimum characters
              </FormHelperText>
            </FormControl>
          </VStack>
        </ModalBody>
        <ModalFooter gap={2}>
          <Button variant="ghost" onClick={handleClose}>Cancel</Button>
          <Button
            colorScheme="red"
            variant="outline"
            isDisabled={!isValid}
            isLoading={isLoading}
            onClick={() => onReturn(note)}
          >
            Return to HOD
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
