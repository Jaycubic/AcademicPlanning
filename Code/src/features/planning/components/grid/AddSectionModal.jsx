// src/components/planning/grid/AddSectionModal.jsx
import { useState } from 'react'
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalFooter, ModalBody, ModalCloseButton,
  Button, FormControl, FormLabel, FormHelperText, FormErrorMessage,
  Input, NumberInput, NumberInputField, NumberInputStepper,
  NumberIncrementStepper, NumberDecrementStepper, Stack, Alert, AlertIcon,
  useToast,
} from '@chakra-ui/react'
import { gridService } from '../../../../services/planning/gridService'
import { describeError } from '../../../../utils/planning/describeError'

export function AddSectionModal({
  isOpen,
  onClose,
  offeringId,
  courseCode,
  hasSingleBareSection = false,
  bareSectionId = '',
  onAdded,
}) {
  const toast = useToast()

  const [capacity, setCapacity] = useState(40)
  const [letters, setLetters] = useState('')
  const [isAdding, setIsAdding] = useState(false)

  const isValidLetters = !letters.trim() || /^[A-Z]+$/.test(letters.trim().toUpperCase())

  async function handleSubmit(e) {
    e?.preventDefault()
    if (!offeringId || !isValidLetters) return

    setIsAdding(true)
    try {
      const payload = {
        capacity: Number(capacity),
        letters: letters.trim() ? letters.trim().toUpperCase() : undefined,
      }
      const res = await gridService.addSection(offeringId, payload)
      toast({ status: 'success', title: 'Section added to offering', duration: 2500 })
      onAdded?.(res?.data ?? res)
      onClose()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsAdding(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="md" isCentered>
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent as="form" onSubmit={handleSubmit} borderRadius="16px">
        <ModalHeader fontSize="md" fontWeight="bold">
          Add Section: {courseCode}
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <Stack spacing={4}>
            {hasSingleBareSection && (
              <Alert status="info" borderRadius="10px" fontSize="xs">
                <AlertIcon />
                This offering currently has one section with a bare ID ({bareSectionId}). It will be renamed {bareSectionId}A automatically.
              </Alert>
            )}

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

            <FormControl isInvalid={!isValidLetters}>
              <FormLabel fontSize="xs" fontWeight="600">Section Letter (optional)</FormLabel>
              <Input
                size="sm"
                placeholder="e.g. B (defaults to next available)"
                value={letters}
                onChange={(e) => setLetters(e.target.value.toUpperCase())}
                fontFamily="mono"
                borderRadius="8px"
              />
              {!isValidLetters ? (
                <FormErrorMessage fontSize="10px">Letters must only contain uppercase alphabets (A–Z)</FormErrorMessage>
              ) : (
                <FormHelperText fontSize="10px">Leave empty to auto-assign the next sequence letter</FormHelperText>
              )}
            </FormControl>
          </Stack>
        </ModalBody>

        <ModalFooter gap={2}>
          <Button size="sm" variant="ghost" onClick={onClose} isDisabled={isAdding}>
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            colorScheme="blue"
            isLoading={isAdding}
            isDisabled={!isValidLetters || !capacity}
            borderRadius="8px"
          >
            Add Section
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
