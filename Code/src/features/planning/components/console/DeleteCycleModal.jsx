// Confirm-by-typing dialog for deleting a planning cycle ("plan"). The server decides whether it is allowed and
// explains why not; deleting removes the plan's allocation, offerings, sections and stage progress.
import { useState } from 'react'
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalFooter, ModalBody, ModalCloseButton,
  Button, FormControl, FormLabel, Input, Text, Alert, AlertIcon,
} from '@chakra-ui/react'
import { cycleService } from '../../../../services/planning/cycleService'

export function DeleteCycleModal({ isOpen, onClose, cycle, onDeleted }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const year = cycle?.academic_year ?? ''
  const matches = Boolean(year) && typed.trim() === year

  function close() {
    setTyped('')
    setError('')
    onClose()
  }

  async function handleDelete() {
    if (!matches || busy) return
    setBusy(true)
    setError('')
    try {
      await cycleService.remove(cycle.id)
      const id = cycle.id
      setTyped('')
      onDeleted(id)
      onClose()
    } catch (err) {
      setError(err?.message || 'The plan could not be deleted.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={close} isCentered>
      <ModalOverlay />
      <ModalContent borderRadius="12px">
        <ModalHeader fontSize="lg" fontWeight="bold">Delete plan {year}?</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <Text fontSize="sm" mb={3}>
            This permanently removes the plan and everything stored under it: allocation, offerings, sections and stage
            progress. Only DRAFT plans can be deleted. This cannot be undone.
          </Text>
          <FormControl>
            <FormLabel fontSize="sm">Type {year} to confirm</FormLabel>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={year} autoComplete="off" />
          </FormControl>
          {error && (
            <Alert status="error" mt={3} borderRadius="8px" fontSize="sm">
              <AlertIcon />
              {error}
            </Alert>
          )}
        </ModalBody>
        <ModalFooter gap={2}>
          <Button variant="ghost" onClick={close} isDisabled={busy}>Cancel</Button>
          <Button colorScheme="red" onClick={handleDelete} isDisabled={!matches} isLoading={busy}>Delete plan</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
