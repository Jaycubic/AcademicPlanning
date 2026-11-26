// src/components/planning/grid/UnmergeConfirm.jsx
import { useState } from 'react'
import {
  AlertDialog, AlertDialogBody, AlertDialogFooter,
  AlertDialogHeader, AlertDialogContent, AlertDialogOverlay,
  Button, Text, useToast,
} from '@chakra-ui/react'
import { useRef } from 'react'
import { gridService } from '../../../../services/planning/gridService'
import { describeError } from '../../../../utils/planning/describeError'

export function UnmergeConfirm({
  isOpen,
  onClose,
  row,
  onUnmerged,
}) {
  const toast = useToast()
  const cancelRef = useRef(null)
  const [isUnmerging, setIsUnmerging] = useState(false)

  async function handleUnmerge() {
    if (!row?.section_pk) return
    setIsUnmerging(true)
    try {
      const res = await gridService.unmerge(row.section_pk)
      toast({ status: 'success', title: 'Section unmerged into constituent sections', duration: 3000 })
      onUnmerged?.(res?.data ?? res)
      onClose()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsUnmerging(false)
    }
  }

  return (
    <AlertDialog
      isOpen={isOpen}
      leastDestructiveRef={cancelRef}
      onClose={onClose}
      isCentered
    >
      <AlertDialogOverlay backdropFilter="blur(4px)" />
      <AlertDialogContent borderRadius="16px" mx={4}>
        <AlertDialogHeader fontSize="md" fontWeight="bold">
          Unmerge Section: {row?.section_id || row?.course_code}
        </AlertDialogHeader>

        <AlertDialogBody fontSize="sm" color="gray.600">
          <Text mb={2}>
            This merged section will be split back into its constituent individual sections with capacity distributed evenly across them.
          </Text>
          <Text fontSize="xs" color="gray.500">
            Note: Original individual capacities prior to merging are not automatically restored (audit history retains them).
          </Text>
        </AlertDialogBody>

        <AlertDialogFooter gap={2}>
          <Button ref={cancelRef} onClick={onClose} size="sm" variant="ghost" isDisabled={isUnmerging}>
            Cancel
          </Button>
          <Button
            colorScheme="blue"
            onClick={handleUnmerge}
            isLoading={isUnmerging}
            size="sm"
            borderRadius="8px"
          >
            Unmerge
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
