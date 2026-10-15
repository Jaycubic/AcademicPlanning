// Code/src/components/planning/workflow/crosslist/RuleEditorDrawer.jsx
import React, { useState, useEffect } from 'react';
import {
  Drawer,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerOverlay,
  DrawerContent,
  DrawerCloseButton,
  Button,
  Flex,
  FormControl,
  FormLabel,
  Input,
  Select,
  Textarea,
  VStack,
  HStack,
  Text,
  Badge,
  Box,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  FormErrorMessage,
  Spinner,
} from '@chakra-ui/react';
import { crossListService } from '../../../../services/planning/crossListService';

export function RuleEditorDrawer({
  isOpen,
  onClose,
  cycleId,
  scopeBatches = [],
  editingRule = null,
  onSaved,
}) {
  const isEditing = Boolean(editingRule);

  const [batch, setBatch] = useState('');
  const [major, setMajor] = useState('');
  const [minor, setMinor] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [conflictInput, setConflictInput] = useState('');
  const [note, setNote] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Impact preview state
  const [impact, setImpact] = useState(null);
  const [isLoadingImpact, setIsLoadingImpact] = useState(false);

  useEffect(() => {
    if (editingRule) {
      setBatch(editingRule.batch || '');
      setMajor(editingRule.major || '');
      setMinor(editingRule.minor || '');
      setCourseCode(editingRule.course_code || '');
      setConflictInput(
        Array.isArray(editingRule.conflict_codes)
          ? editingRule.conflict_codes.join(', ')
          : ''
      );
      setNote(editingRule.note || '');
    } else {
      setBatch(scopeBatches[0] || '');
      setMajor('');
      setMinor('');
      setCourseCode('');
      setConflictInput('');
      setNote('');
    }
    setErrorMsg('');
    setImpact(null);
  }, [editingRule, isOpen, scopeBatches]);

  const parseCodes = (text) =>
    text
      .split(/[,/;]+/)
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);

  // Validate form
  const validate = () => {
    if (!batch) return 'Batch is required';
    const main = courseCode.trim().toUpperCase();
    if (!main) return 'Course code is required';

    const conflicts = parseCodes(conflictInput);
    if (conflicts.length === 0) {
      return 'At least one conflicting course code is required';
    }

    if (conflicts.includes(main)) {
      return `Course code ${main} cannot conflict with itself!`;
    }

    return null;
  };

  const handleFetchImpact = async () => {
    const err = validate();
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg('');
    setIsLoadingImpact(true);
    try {
      const draft = {
        batch,
        major: major || null,
        minor: minor || null,
        course_code: courseCode.trim().toUpperCase(),
        conflict_codes: parseCodes(conflictInput),
      };
      const res = await crossListService.previewImpact(cycleId, draft);
      setImpact(res.data);
    } catch (e) {
      setErrorMsg(e.message || 'Failed to calculate impact');
    } finally {
      setIsLoadingImpact(false);
    }
  };

  const handleSave = async () => {
    const err = validate();
    if (err) {
      setErrorMsg(err);
      return;
    }

    setIsSaving(true);
    setErrorMsg('');
    try {
      const payload = {
        batch,
        major: major.trim() || null,
        minor: minor.trim() || null,
        course_code: courseCode.trim().toUpperCase(),
        conflict_codes: parseCodes(conflictInput),
        note: note.trim() || null,
      };

      if (isEditing) {
        await crossListService.updateRule(cycleId, editingRule.id, payload);
      } else {
        await crossListService.createRule(cycleId, payload);
      }

      onSaved?.();
      onClose();
    } catch (e) {
      setErrorMsg(e.response?.data?.message || e.message || 'Error saving rule');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Drawer isOpen={isOpen} placement="right" size="md" onClose={onClose}>
      <DrawerOverlay />
      <DrawerContent>
        <DrawerCloseButton />
        <DrawerHeader borderBottomWidth="1px">
          {isEditing ? 'Edit Cross-Listing Rule' : 'Add Cross-Listing Rule'}
        </DrawerHeader>

        <DrawerBody>
          <VStack spacing={4} align="stretch" py={3}>
            {errorMsg && (
              <Alert status="error" borderRadius="md" py={2}>
                <AlertIcon />
                <Text fontSize="sm">{errorMsg}</Text>
              </Alert>
            )}

            <FormControl isRequired>
              <FormLabel fontSize="sm">Batch</FormLabel>
              {scopeBatches.length > 0 ? (
                <Select
                  value={batch}
                  onChange={(e) => setBatch(e.target.value)}
                  placeholder="Select Batch"
                >
                  {scopeBatches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  value={batch}
                  onChange={(e) => setBatch(e.target.value)}
                  placeholder="e.g. UG2024"
                />
              )}
            </FormControl>

            <HStack spacing={3}>
              <FormControl>
                <FormLabel fontSize="sm">Major (optional)</FormLabel>
                <Input
                  value={major}
                  onChange={(e) => setMajor(e.target.value)}
                  placeholder="e.g. Economics (blank = batch-wide)"
                />
              </FormControl>

              <FormControl>
                <FormLabel fontSize="sm">Minor (optional)</FormLabel>
                <Input
                  value={minor}
                  onChange={(e) => setMinor(e.target.value)}
                  placeholder="e.g. Finance"
                />
              </FormControl>
            </HStack>

            <FormControl isRequired>
              <FormLabel fontSize="sm">Main Course Code</FormLabel>
              <Input
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value.toUpperCase())}
                placeholder="e.g. ECO101"
              />
            </FormControl>

            <FormControl isRequired>
              <FormLabel fontSize="sm">Conflicting Course Codes</FormLabel>
              <Input
                value={conflictInput}
                onChange={(e) => setConflictInput(e.target.value.toUpperCase())}
                placeholder="e.g. ECO102, ECO103 (comma-separated)"
              />
              <Text fontSize="xs" color="gray.500" mt={1}>
                Separate with commas, slashes, or semicolons. Pairs are main ↔ each replacement.
              </Text>
            </FormControl>

            <FormControl>
              <FormLabel fontSize="sm">Note / Rationale</FormLabel>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Why are these courses mutually exclusive?"
                rows={2}
              />
            </FormControl>

            {/* Impact Preview Section */}
            <Box
              p={3}
              bg="gray.50"
              borderRadius="md"
              border="1px solid"
              borderColor="gray.200"
            >
              <Flex justify="space-between" align="center" mb={2}>
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.600">
                  Live Impact Preview
                </Text>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={handleFetchImpact}
                  isLoading={isLoadingImpact}
                >
                  Calculate Impact
                </Button>
              </Flex>

              {impact ? (
                <VStack align="stretch" spacing={2} fontSize="xs">
                  <Text>
                    <strong>{impact.matchingStudentsCount}</strong> students match this rule&apos;s scope.
                  </Text>
                  <Text color={impact.conflictingStudentsCount > 0 ? 'red.600' : 'green.600'}>
                    <strong>{impact.conflictingStudentsCount}</strong> students currently hold both courses.
                  </Text>
                  {impact.sampleStudents?.length > 0 && (
                    <Box mt={1}>
                      <Text fontWeight="semibold" mb={1}>
                        Sample affected students:
                      </Text>
                      {impact.sampleStudents.map((s) => (
                        <Text key={s.student_id} color="gray.700">
                          • {s.student_id} ({s.student_name} - {s.major || 'Undeclared'})
                        </Text>
                      ))}
                    </Box>
                  )}
                </VStack>
              ) : (
                <Text fontSize="xs" color="gray.500">
                  Click &quot;Calculate Impact&quot; to test student enrollment overlap before saving.
                </Text>
              )}
            </Box>
          </VStack>
        </DrawerBody>

        <DrawerFooter borderTopWidth="1px">
          <Button variant="ghost" mr={3} onClick={onClose} isDisabled={isSaving}>
            Cancel
          </Button>
          <Button
            colorScheme="blue"
            onClick={handleSave}
            isLoading={isSaving}
          >
            {isEditing ? 'Save Changes' : 'Create Rule'}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
