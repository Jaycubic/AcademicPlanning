// src/components/planning/workspace/NewFacultyForm.jsx
import {
  VStack, HStack, Input, Select, Checkbox, Button, FormControl,
  FormLabel, FormHelperText, Divider, Text,
} from '@chakra-ui/react';
import { useState } from 'react';
import { FACULTY_TYPES } from '../../../../utils/planning/facultyType';

/**
 * Inline form to add an unlisted/new faculty member.
 * Calls onSubmit({ name_raw, employment_type, is_new }) on confirm.
 */
export function NewFacultyForm({ onSubmit, onCancel }) {
  const [name, setName] = useState('');
  const [type, setType] = useState('Visiting');
  const [isNew, setIsNew] = useState(true);

  function handleSubmit() {
    if (!name.trim()) return;
    onSubmit({ name_raw: name.trim(), employment_type: type, is_new: isNew });
  }

  return (
    <VStack align="stretch" spacing={3} px={3} py={2} bg="gray.50" borderRadius="md">
      <Text fontSize="xs" fontWeight="semibold" color="gray.600">Add unlisted faculty</Text>
      <FormControl isRequired>
        <FormLabel fontSize="xs">Name</FormLabel>
        <Input
          size="sm"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Full name"
          autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit(); }}
        />
      </FormControl>
      <FormControl>
        <FormLabel fontSize="xs">Type</FormLabel>
        <Select size="sm" value={type} onChange={(e) => setType(e.target.value)}>
          {FACULTY_TYPES.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </Select>
      </FormControl>
      <Checkbox
        size="sm"
        isChecked={isNew}
        onChange={(e) => setIsNew(e.target.checked)}
        fontSize="xs"
      >
        New joiner / not in faculty list
      </Checkbox>
      <HStack>
        <Button size="xs" colorScheme="blue" onClick={handleSubmit} isDisabled={!name.trim()}>
          Add
        </Button>
        <Button size="xs" variant="ghost" onClick={onCancel}>Cancel</Button>
      </HStack>
    </VStack>
  );
}
