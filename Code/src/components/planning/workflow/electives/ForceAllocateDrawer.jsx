// Code/src/components/planning/workflow/electives/ForceAllocateDrawer.jsx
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
  VStack,
  HStack,
  Text,
  Input,
  Select,
  FormControl,
  FormLabel,
  Textarea,
  Alert,
  AlertIcon,
  Checkbox,
  Divider,
  Spinner,
  Badge,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Box,
  Flex,
} from '@chakra-ui/react';
import { ExclamationTriangleIcon, InformationCircleIcon } from '@heroicons/react/24/outline';

/**
 * Drawer for force allocating electives to students.
 * Allows scope selection (batch → major/minor → students), conflict preview, and override.
 */
export function ForceAllocateDrawer({
  isOpen,
  onClose,
  onConfirm,
  cycleId,
  scopeBatches = [],
  isLoading = false,
}) {
  const [scopeType, setScopeType] = useState('batch'); // 'batch' | 'students'
  const [batch, setBatch] = useState('');
  const [major, setMajor] = useState('');
  const [minor, setMinor] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [studentIds, setStudentIds] = useState('');
  const [reason, setReason] = useState('');
  const [override, setOverride] = useState(false);
  const [preview, setPreview] = useState(null);
  const [isPreviewing, setIsPreviewing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      // Reset form
      setScopeType('batch');
      setBatch('');
      setMajor('');
      setMinor('');
      setCourseCode('');
      setStudentIds('');
      setReason('');
      setOverride(false);
      setPreview(null);
    }
  }, [isOpen]);

  const handlePreview = async () => {
    if (!courseCode) return;

    setIsPreviewing(true);
    try {
      // This would call a preview endpoint - for now, simulate
      // In real implementation, call a preview API
      setPreview({
        targetCount: scopeType === 'batch' ? 150 : studentIds.split(',').filter(Boolean).length,
        conflicts: scopeType === 'batch' ? [
          { student_id: 'UGLE2026001', conflict_with: ['ACCT301'] },
          { student_id: 'UGLE2026005', conflict_with: ['ACCT301'] },
        ] : [],
      });
    } catch (e) {
      console.error('Preview failed:', e);
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleConfirm = () => {
    if (!courseCode || !reason) return;

    const scope = scopeType === 'batch'
      ? { batch, major: major || undefined, minor: minor || undefined }
      : { students: studentIds.split(',').map(s => s.trim()).filter(Boolean) };

    onConfirm({
      scope,
      course_code: courseCode,
      reason,
      override,
    });
  };

  const isValid = courseCode && reason.trim().length >= 3 && (
    scopeType === 'batch' ? batch : studentIds.trim().length > 0
  );

  const hasConflicts = preview && preview.conflicts && preview.conflicts.length > 0;

  return (
    <Drawer isOpen={isOpen} placement="right" onClose={onClose} size="md">
      <DrawerOverlay />
      <DrawerContent>
        <DrawerCloseButton />
        <DrawerHeader>Force Allocate Elective</DrawerHeader>

        <DrawerBody>
          <VStack spacing={4} align="stretch">
            {/* Scope Type Toggle */}
            <HStack spacing={4}>
              <Button
                size="sm"
                variant={scopeType === 'batch' ? 'solid' : 'outline'}
                colorScheme={scopeType === 'batch' ? 'blue' : 'gray'}
                onClick={() => setScopeType('batch')}
              >
                By Batch
              </Button>
              <Button
                size="sm"
                variant={scopeType === 'students' ? 'solid' : 'outline'}
                colorScheme={scopeType === 'students' ? 'blue' : 'gray'}
                onClick={() => setScopeType('students')}
              >
                By Student IDs
              </Button>
            </HStack>

            {/* Batch Scope */}
            {scopeType === 'batch' && (
              <VStack spacing={3} align="stretch">
                <FormControl isRequired>
                  <FormLabel>Batch</FormLabel>
                  <Select
                    placeholder="Select batch"
                    value={batch}
                    onChange={(e) => setBatch(e.target.value)}
                  >
                    {scopeBatches.map(b => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </Select>
                </FormControl>

                <FormControl>
                  <FormLabel>Major (optional)</FormLabel>
                  <Input
                    placeholder="e.g., Computer Science"
                    value={major}
                    onChange={(e) => setMajor(e.target.value)}
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Minor (optional)</FormLabel>
                  <Input
                    placeholder="e.g., Data Science"
                    value={minor}
                    onChange={(e) => setMinor(e.target.value)}
                  />
                </FormControl>
              </VStack>
            )}

            {/* Student IDs Scope */}
            {scopeType === 'students' && (
              <FormControl isRequired>
                <FormLabel>Student IDs</FormLabel>
                <Textarea
                  placeholder="Enter student IDs separated by commas&#10;e.g., UGLE2026001, UGLE2026002, UGLE2026003"
                  value={studentIds}
                  onChange={(e) => setStudentIds(e.target.value)}
                  rows={4}
                />
                <Text fontSize="xs" color="gray.500" mt={1}>
                  Comma-separated student IDs
                </Text>
              </FormControl>
            )}

            <Divider />

            {/* Course Code */}
            <FormControl isRequired>
              <FormLabel>Course Code</FormLabel>
              <Input
                placeholder="e.g., ACCT301"
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value.toUpperCase())}
              />
            </FormControl>

            {/* Preview Button */}
            <Button
              size="sm"
              variant="outline"
              onClick={handlePreview}
              isDisabled={!courseCode || isPreviewing}
              leftIcon={<InformationCircleIcon className="h-4 w-4" />}
            >
              {isPreviewing ? 'Previewing...' : 'Preview Conflicts'}
            </Button>

            {/* Preview Results */}
            {preview && (
              <VStack spacing={3} align="stretch">
                <Alert status="info" borderRadius="md">
                  <AlertIcon />
                  <Box>
                    <Text fontSize="sm" fontWeight="semibold">
                      {preview.targetCount} students will be affected
                    </Text>
                    {hasConflicts && (
                      <Text fontSize="xs" color="red.600" mt={1}>
                        {preview.conflicts.length} conflict(s) detected
                      </Text>
                    )}
                  </Box>
                </Alert>

                {hasConflicts && (
                  <Box>
                    <Text fontSize="sm" fontWeight="semibold" mb={2}>
                      Conflicts (will be skipped unless overridden):
                    </Text>
                    <Box borderWidth="1px" borderRadius="md" overflow="hidden">
                      <Table size="sm">
                        <Thead bg="gray.50">
                          <Tr>
                            <Th>Student ID</Th>
                            <Th>Conflict With</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {preview.conflicts.map((conflict, idx) => (
                            <Tr key={idx}>
                              <Td>{conflict.student_id}</Td>
                              <Td>
                                {conflict.conflict_with.map(code => (
                                  <Badge key={code} mr={1} colorScheme="red">
                                    {code}
                                  </Badge>
                                ))}
                              </Td>
                            </Tr>
                          ))}
                        </Tbody>
                      </Table>
                    </Box>

                    <Checkbox
                      mt={3}
                      isChecked={override}
                      onChange={(e) => setOverride(e.target.checked)}
                      colorScheme="orange"
                    >
                      <Text fontSize="sm">
                        Override conflicts and force allocate anyway (audit-logged)
                      </Text>
                    </Checkbox>
                  </Box>
                )}
              </VStack>
            )}

            <Divider />

            {/* Reason */}
            <FormControl isRequired>
              <FormLabel>Reason</FormLabel>
              <Textarea
                placeholder="Provide a reason for this force allocation..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
              />
              <Text fontSize="xs" color="gray.500" mt={1}>
                Audit-logged. Minimum 3 characters required.
              </Text>
            </FormControl>
          </VStack>
        </DrawerBody>

        <DrawerFooter>
          <Button variant="outline" onClick={onClose} isDisabled={isLoading}>
            Cancel
          </Button>
          <Button
            colorScheme="blue"
            onClick={handleConfirm}
            isDisabled={!isValid || isLoading}
            isLoading={isLoading}
          >
            Force Allocate
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
