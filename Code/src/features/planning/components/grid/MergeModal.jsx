// src/components/planning/grid/MergeModal.jsx
import { useState, useMemo } from 'react'
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalFooter, ModalBody, ModalCloseButton,
  Button, FormControl, FormLabel, NumberInput, NumberInputField,
  RadioGroup, Radio, Stack, Table, Thead, Tbody, Tr, Th, Td,
  Text, Alert, AlertIcon, Badge, Flex, Box, useToast,
} from '@chakra-ui/react'
import { gridService } from '../../../../services/planning/gridService'
import { describeError } from '../../../../utils/planning/describeError'

export function MergeModal({
  isOpen,
  onClose,
  selectedRows = [],
  onMerged,
}) {
  const toast = useToast()

  // Validate offering homogeneity
  const offeringIds = new Set(selectedRows.map((r) => r.offering_id).filter(Boolean))
  const isSameOffering = offeringIds.size === 1
  const defaultCapacitySum = selectedRows.reduce((acc, r) => acc + (Number(r.capacity) || 0), 0)

  const [capacity, setCapacity] = useState(defaultCapacitySum || 80)
  const [facultyResolution, setFacultyResolution] = useState('DROP') // or section_pk of chosen faculty
  const [isMerging, setIsMerging] = useState(false)

  // Identify distinct faculty across selected sections
  const facultyVariants = useMemo(() => {
    const list = []
    const seenNames = new Set()
    for (const r of selectedRows) {
      if (r.pf_name && r.pf_name !== 'TBD' && !seenNames.has(r.pf_name)) {
        seenNames.add(r.pf_name)
        list.push({ pk: r.section_pk, section_id: r.section_id, name: r.pf_name, type: r.pf_type })
      }
    }
    return list
  }, [selectedRows])

  const hasFacultyConflict = facultyVariants.length > 1

  // Result ID preview: combined letters e.g. A + B -> AB
  const lettersCombined = selectedRows
    .map((r) => {
      const match = (r.section_id || '').match(/[A-Z]+$/)
      return match ? match[0] : ''
    })
    .join('')

  const basePrefix = selectedRows[0]?.section_id?.replace(/[A-Z]+$/, '') || ''
  const previewSectionId = `${basePrefix}${lettersCombined}`

  async function handleMerge() {
    if (!isSameOffering || selectedRows.length < 2) return

    setIsMerging(true)
    try {
      const payload = {
        section_pks: selectedRows.map((r) => r.section_pk),
        capacity: Number(capacity),
        keep_faculty_from_pk: facultyResolution !== 'DROP' ? Number(facultyResolution) : undefined,
      }

      const res = await gridService.merge(payload)
      toast({ status: 'success', title: 'Sections merged successfully', duration: 3000 })
      onMerged?.(res?.data ?? res)
      onClose()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsMerging(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" isCentered>
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent borderRadius="16px">
        <ModalHeader fontSize="md" fontWeight="bold">Merge Sections</ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <Stack spacing={4}>
            {!isSameOffering ? (
              <Alert status="error" borderRadius="10px" fontSize="xs">
                <AlertIcon />
                Merge is only possible between sections within the same course offering. You selected sections from different offerings.
              </Alert>
            ) : selectedRows.length < 2 ? (
              <Alert status="warning" borderRadius="10px" fontSize="xs">
                <AlertIcon />
                Please select at least 2 sections to merge.
              </Alert>
            ) : null}

            {/* Selected Sections Table */}
            <Box border="1px solid #E2E8F0" borderRadius="10px" overflow="hidden">
              <Table size="sm" variant="simple">
                <Thead bg="gray.50">
                  <Tr>
                    <Th fontSize="10px">Section ID</Th>
                    <Th fontSize="10px">Course</Th>
                    <Th fontSize="10px" isNumeric>Capacity</Th>
                    <Th fontSize="10px">Primary Faculty</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {selectedRows.map((r) => (
                    <Tr key={r.section_pk} fontSize="xs">
                      <Td fontFamily="mono" fontWeight="600">{r.section_id || '—'}</Td>
                      <Td>{r.course_code}</Td>
                      <Td isNumeric>{r.capacity}</Td>
                      <Td>{r.pf_name || '—'}</Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </Box>

            {/* Result ID preview */}
            <Flex p={3} bg="purple.50" borderRadius="10px" justify="space-between" align="center">
              <Text fontSize="xs" fontWeight="600" color="purple.900">Result Section ID (Preview):</Text>
              <Badge colorScheme="purple" fontSize="sm" fontFamily="mono" px={3} py={1} borderRadius="6px">
                {previewSectionId || 'MERGED'}
              </Badge>
            </Flex>

            {/* Combined Capacity */}
            <FormControl isRequired isDisabled={!isSameOffering || selectedRows.length < 2}>
              <FormLabel fontSize="xs" fontWeight="600">Merged Section Capacity</FormLabel>
              <NumberInput
                size="sm"
                min={1}
                max={2000}
                value={capacity}
                onChange={(_, v) => setCapacity(v)}
                borderRadius="8px"
              >
                <NumberInputField borderRadius="8px" />
              </NumberInput>
            </FormControl>

            {/* Faculty Conflict Handling */}
            {hasFacultyConflict && (
              <Box p={3} border="1px solid #FED7AA" borderRadius="10px" bg="orange.50">
                <Text fontSize="xs" fontWeight="bold" color="orange.800" mb={2}>
                  Faculty Conflict: Selected sections have different assigned faculty.
                </Text>
                <RadioGroup value={facultyResolution} onChange={setFacultyResolution} size="sm">
                  <Stack spacing={1.5}>
                    <Radio value="DROP">Drop all faculty (set Primary Faculty to TBD)</Radio>
                    {facultyVariants.map((fv) => (
                      <Radio key={fv.pk} value={String(fv.pk)}>
                        Keep faculty from section {fv.section_id}: <strong>{fv.name}</strong> ({fv.type || 'Regular'})
                      </Radio>
                    ))}
                  </Stack>
                </RadioGroup>
              </Box>
            )}
          </Stack>
        </ModalBody>

        <ModalFooter gap={2}>
          <Button size="sm" variant="ghost" onClick={onClose} isDisabled={isMerging}>
            Cancel
          </Button>
          <Button
            size="sm"
            colorScheme="blue"
            onClick={handleMerge}
            isLoading={isMerging}
            isDisabled={!isSameOffering || selectedRows.length < 2}
            borderRadius="8px"
          >
            Merge Sections
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
