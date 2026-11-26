// src/components/planning/grid/SectionEditModal.jsx
import { useState, useEffect } from 'react'
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalFooter, ModalBody, ModalCloseButton,
  Button, FormControl, FormLabel, FormHelperText, Input, Select, Textarea,
  Switch, Checkbox, NumberInput, NumberInputField, NumberInputStepper,
  NumberIncrementStepper, NumberDecrementStepper, Stack, Text, Alert, AlertIcon,
  useToast, SimpleGrid, Box,
} from '@chakra-ui/react'
import { gridService } from '../../../../services/planning/gridService'
import { describeError } from '../../../../utils/planning/describeError'

const ATTRIBUTES = [
  { value: '', label: 'Inherit from offering' },
  { value: 'Core', label: 'Core' },
  { value: 'Elective', label: 'Elective' },
  { value: 'Foundation Core', label: 'Foundation Core' },
  { value: 'Capstone', label: 'Capstone' },
  { value: '-', label: 'None (-)' },
]

export function SectionEditModal({
  isOpen,
  onClose,
  row,
  onSaved,
}) {
  const toast = useToast()

  const [capacity, setCapacity] = useState(40)
  const [sectionId, setSectionId] = useState('')
  const [attribute, setAttribute] = useState('')
  const [remark, setRemark] = useState('')
  const [locked, setLocked] = useState(false)
  const [keepUnlocked, setKeepUnlocked] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!row) return
    setCapacity(row.capacity ?? 40)
    setSectionId(row.section_id ?? '')
    setAttribute(row.attribute ?? '')
    setRemark(row.remark ?? '')
    setLocked(!!row.locked)
    setKeepUnlocked(false)
  }, [row, isOpen])

  async function handleSave(e) {
    e?.preventDefault()
    if (!row?.section_pk) return

    setIsSaving(true)
    try {
      const payload = {
        capacity: Number(capacity),
        section_id: sectionId.trim() ? sectionId.trim().toUpperCase() : null,
        attribute: attribute || null,
        remark: remark.trim() || null,
        locked: keepUnlocked ? false : locked,
        keep_unlocked: keepUnlocked,
        expected_updated_at: row.updated_at,
      }

      const res = await gridService.patchSection(row.section_pk, payload)
      const updated = res?.data ?? res

      if (res?.warnings && res.warnings.length > 0) {
        toast({
          status: 'warning',
          title: 'Section saved with notices',
          description: res.warnings.join('; '),
          duration: 5000,
          isClosable: true,
        })
      } else {
        toast({ status: 'success', title: 'Section updated', duration: 2500 })
      }

      onSaved?.(updated)
      onClose()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" isCentered>
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent as="form" onSubmit={handleSave} borderRadius="16px">
        <ModalHeader fontSize="md" fontWeight="bold">
          Edit Section: {row?.course_code} ({row?.section_id || 'No ID'})
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <Stack spacing={4}>
            <Alert status="info" borderRadius="10px" fontSize="xs">
              <AlertIcon />
              Editing capacity, ID, or attributes marks this section as <strong>MANUAL</strong> and automatically locks it unless overridden below.
            </Alert>

            <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={3}>
              <FormControl isRequired>
                <FormLabel fontSize="xs" fontWeight="600">Capacity</FormLabel>
                <NumberInput
                  size="sm"
                  min={1}
                  max={1000}
                  value={capacity}
                  onChange={(_, v) => setCapacity(v)}
                  borderRadius="8px"
                >
                  <NumberInputField borderRadius="8px" />
                  <NumberInputStepper>
                    <NumberIncrementStepper />
                    <NumberDecrementStepper />
                  </NumberInputStepper>
                </NumberInput>
              </FormControl>

              <FormControl>
                <FormLabel fontSize="xs" fontWeight="600">Section ID</FormLabel>
                <Input
                  size="sm"
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value.toUpperCase())}
                  placeholder="e.g. UGSEM3A"
                  maxLength={40}
                  fontFamily="mono"
                  borderRadius="8px"
                />
                <FormHelperText fontSize="10px">Leave empty to clear</FormHelperText>
              </FormControl>
            </SimpleGrid>

            <FormControl>
              <FormLabel fontSize="xs" fontWeight="600">Major / Minor Attribute</FormLabel>
              <Select
                size="sm"
                value={attribute}
                onChange={(e) => setAttribute(e.target.value)}
                borderRadius="8px"
              >
                {ATTRIBUTES.map((a) => (
                  <option key={a.value} value={a.value}>{a.label}</option>
                ))}
              </Select>
            </FormControl>

            <FormControl>
              <FormLabel fontSize="xs" fontWeight="600">Remark (max 500 chars)</FormLabel>
              <Textarea
                size="sm"
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                maxLength={500}
                rows={3}
                placeholder="Operational notes, e.g. Lab room A, Saturday slot..."
                borderRadius="8px"
              />
              <Text fontSize="10px" color="gray.400" textAlign="right">{remark.length}/500</Text>
            </FormControl>

            <Box p={3} bg="gray.50" borderRadius="10px">
              <FormControl display="flex" alignItems="center" mb={2}>
                <Box flex="1">
                  <FormLabel fontSize="xs" fontWeight="600" mb={0}>Locked Section</FormLabel>
                  <FormHelperText fontSize="10px">Locked sections are never overwritten by the engine.</FormHelperText>
                </Box>
                <Switch
                  isChecked={locked}
                  onChange={(e) => setLocked(e.target.checked)}
                  colorScheme="blue"
                  isDisabled={keepUnlocked}
                />
              </FormControl>

              <Checkbox
                size="sm"
                isChecked={keepUnlocked}
                onChange={(e) => setKeepUnlocked(e.target.checked)}
                colorScheme="orange"
              >
                <Text fontSize="xs">Keep section unlocked after saving manual changes</Text>
              </Checkbox>
            </Box>
          </Stack>
        </ModalBody>

        <ModalFooter gap={2}>
          <Button size="sm" variant="ghost" onClick={onClose} isDisabled={isSaving}>
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            colorScheme="blue"
            isLoading={isSaving}
            borderRadius="8px"
          >
            Save Changes
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
