// src/components/planning/console/LifecycleBar.jsx
import {
  Box, Flex, Text, Icon, Button, Menu, MenuButton, MenuList, MenuItem,
  HStack, Tooltip, Badge,
} from '@chakra-ui/react'
import { CheckCircleIcon, ChevronRightIcon, EllipsisVerticalIcon } from '@heroicons/react/24/outline'
import { CYCLE_STEPS, CYCLE_STATUS } from '../../../../components/planning/tokens'
import { ConfirmDialog } from '../../../../components/planning/ConfirmDialog'
import { useState } from 'react'
import { Textarea, FormControl, FormLabel } from '@chakra-ui/react'

/**
 * 6-step horizontal lifecycle stepper + Advance/Move-back controls.
 */
export function LifecycleBar({ cycle, onTransition, isTransitioning }) {
  const currentIdx = CYCLE_STEPS.indexOf(cycle?.status ?? 'DRAFT')
  const [showConfirm, setShowConfirm] = useState(false)
  const [targetStep, setTargetStep] = useState(null)
  const [reason, setReason] = useState('')
  const [isBack, setIsBack] = useState(false)

  const allowedForward = (cycle?.allowed_transitions ?? []).filter(
    (t) => CYCLE_STEPS.indexOf(t) > currentIdx
  )
  const allowedBack = (cycle?.allowed_transitions ?? []).filter(
    (t) => CYCLE_STEPS.indexOf(t) < currentIdx
  )

  const nextStep = allowedForward[0]

  function handleAdvance() {
    if (!nextStep) return
    if (nextStep === 'LOCKED') {
      setTargetStep('LOCKED')
      setIsBack(false)
      setShowConfirm(true)
    } else {
      onTransition?.({ to: nextStep })
    }
  }

  function handleBack(step) {
    setTargetStep(step)
    setIsBack(true)
    setReason('')
    setShowConfirm(true)
  }

  function handleConfirm() {
    if (!reason.trim() || reason.trim().length < 10) return
    onTransition?.({ to: targetStep, reason: reason.trim() })
    setShowConfirm(false)
  }

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={4} mb={4}>
      {/* Step dots */}
      <Flex align="center" gap={0} mb={4} overflowX="auto">
        {CYCLE_STEPS.map((step, idx) => {
          const token = CYCLE_STATUS[step] ?? { label: step, colorScheme: 'gray' }
          const isDone = idx < currentIdx
          const isCurrent = idx === currentIdx
          return (
            <Flex key={step} align="center" flex={idx < CYCLE_STEPS.length - 1 ? '1' : undefined} minW="fit-content">
              <Flex direction="column" align="center" gap={1}>
                <Box
                  w={8} h={8}
                  borderRadius="full"
                  bg={isDone ? 'blue.500' : isCurrent ? `${token.colorScheme}.400` : 'gray.100'}
                  border="2px solid"
                  borderColor={isDone ? 'blue.500' : isCurrent ? `${token.colorScheme}.400` : 'gray.200'}
                  display="flex" alignItems="center" justifyContent="center"
                >
                  {isDone
                    ? <Icon as={CheckCircleIcon} boxSize={4} color="white" />
                    : <Text fontSize="xs" fontWeight="700" color={isCurrent ? 'white' : 'gray.400'}>{idx + 1}</Text>
                  }
                </Box>
                <Text fontSize="10px" fontWeight={isCurrent ? '700' : '500'} color={isCurrent ? `${token.colorScheme}.600` : 'gray.400'} whiteSpace="nowrap">
                  {token.label}
                </Text>
              </Flex>
              {idx < CYCLE_STEPS.length - 1 && (
                <Box flex="1" h="2px" bg={isDone ? 'blue.300' : 'gray.100'} mx={1} />
              )}
            </Flex>
          )
        })}
      </Flex>

      {/* Controls */}
      <Flex align="center" gap={2} flexWrap="wrap">
        {nextStep && (
          <Button
            size="sm"
            colorScheme="blue"
            rightIcon={<Icon as={ChevronRightIcon} boxSize={4} />}
            onClick={handleAdvance}
            isLoading={isTransitioning}
            borderRadius="8px"
          >
            Advance to {CYCLE_STATUS[nextStep]?.label ?? nextStep}
          </Button>
        )}

        {allowedBack.length > 0 && (
          <Menu>
            <MenuButton as={Button} size="sm" variant="ghost" rightIcon={<Icon as={EllipsisVerticalIcon} boxSize={4} />}>
              More
            </MenuButton>
            <MenuList>
              {allowedBack.map((s) => (
                <MenuItem key={s} fontSize="sm" onClick={() => handleBack(s)}>
                  Move back to {CYCLE_STATUS[s]?.label ?? s}
                </MenuItem>
              ))}
            </MenuList>
          </Menu>
        )}
      </Flex>

      {/* Confirm with reason */}
      <ConfirmDialog
        isOpen={showConfirm}
        onClose={() => setShowConfirm(false)}
        onConfirm={handleConfirm}
        isLoading={isTransitioning}
        title={isBack ? `Move back to ${CYCLE_STATUS[targetStep]?.label}` : `Lock cycle`}
        confirmLabel={isBack ? 'Move back' : 'Lock'}
        tone={isBack || targetStep === 'LOCKED' ? 'danger' : 'primary'}
        requireText={targetStep === 'LOCKED' ? 'LOCK' : undefined}
      >
        {(isBack || targetStep === 'LOCKED') && (
          <FormControl isRequired>
            <FormLabel fontSize="sm">Reason (min 10 characters)</FormLabel>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Describe why you are making this change…"
              size="sm"
              borderRadius="8px"
              rows={3}
            />
          </FormControl>
        )}
      </ConfirmDialog>
    </Box>
  )
}
