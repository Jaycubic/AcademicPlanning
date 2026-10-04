// src/components/planning/ConfirmDialog.jsx
import { useRef } from 'react'
import {
  AlertDialog, AlertDialogBody, AlertDialogFooter,
  AlertDialogHeader, AlertDialogContent, AlertDialogOverlay,
  Button, Input, FormControl, FormLabel, Text, VStack,
} from '@chakra-ui/react'
import { useState } from 'react'

/**
 * Chakra AlertDialog for destructive confirmations.
 * Props:
 *   isOpen, onClose, onConfirm, isLoading
 *   title, body, confirmLabel
 *   tone: 'danger'|'primary'
 *   requireText?: string — forces typing a word to enable Confirm
 */
export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  isLoading,
  title = 'Are you sure?',
  body,
  confirmLabel = 'Confirm',
  tone = 'primary',
  requireText,
  children,
}) {
  const cancelRef = useRef(null)
  const [typed, setTyped] = useState('')
  const colorScheme = tone === 'danger' ? 'red' : 'blue'
  const canConfirm = requireText ? typed === requireText : true

  function handleClose() {
    setTyped('')
    onClose()
  }

  return (
    <AlertDialog
      isOpen={isOpen}
      leastDestructiveRef={cancelRef}
      onClose={handleClose}
      isCentered
    >
      <AlertDialogOverlay backdropFilter="blur(4px)" />
      <AlertDialogContent borderRadius="16px" mx={4}>
        <AlertDialogHeader fontSize="lg" fontWeight="bold">
          {title}
        </AlertDialogHeader>

        <AlertDialogBody>
          <VStack align="stretch" spacing={4}>
            {body && <Text fontSize="sm" color="gray.600">{body}</Text>}
            {children}
            {requireText && (
              <FormControl>
                <FormLabel fontSize="sm">
                  Type <strong>{requireText}</strong> to confirm
                </FormLabel>
                <Input
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={requireText}
                  size="sm"
                  borderRadius="8px"
                  fontFamily="mono"
                  autoFocus
                />
              </FormControl>
            )}
          </VStack>
        </AlertDialogBody>

        <AlertDialogFooter gap={2}>
          <Button ref={cancelRef} onClick={handleClose} variant="ghost" size="sm" isDisabled={isLoading}>
            Cancel
          </Button>
          <Button
            colorScheme={colorScheme}
            onClick={() => { onConfirm?.(); if (!requireText) handleClose() }}
            isLoading={isLoading}
            isDisabled={!canConfirm}
            size="sm"
          >
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
