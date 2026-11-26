// src/components/planning/grid/BulkBar.jsx
import { useState } from 'react'
import {
  Flex, Box, Text, Button, ButtonGroup, Icon, Popover, PopoverTrigger,
  PopoverContent, PopoverBody, PopoverArrow, NumberInput, NumberInputField,
  HStack, useToast,
} from '@chakra-ui/react'
import {
  LockClosedIcon, LockOpenIcon, ArrowsPointingInIcon,
  XMarkIcon, CheckIcon,
} from '@heroicons/react/24/outline'
import { gridService } from '../../../../services/planning/gridService'
import { describeError } from '../../../../utils/planning/describeError'

export function BulkBar({
  selectedCount = 0,
  selectedPks = [],
  onClear,
  onOpenMerge,
  onUpdated,
  isLocked = false,
}) {
  const toast = useToast()

  const [capacityVal, setCapacityVal] = useState(40)
  const [isUpdating, setIsUpdating] = useState(false)
  const [isCapacityOpen, setIsCapacityOpen] = useState(false)

  if (selectedCount === 0) return null

  async function handleBulkAction(action, extraData = {}) {
    if (selectedPks.length === 0) return
    setIsUpdating(true)
    try {
      const payload = {
        section_pks: selectedPks,
        action,
        ...extraData,
      }
      const res = await gridService.bulkUpdate(payload)
      const data = res?.data ?? res
      const updatedCount = data?.updated ?? selectedPks.length
      const skipped = data?.skipped ?? []

      if (skipped.length > 0) {
        toast({
          status: 'warning',
          title: `Updated ${updatedCount} sections; ${skipped.length} skipped`,
          description: skipped.slice(0, 3).map((s) => `${s.section_id || s.section_pk}: ${s.reason}`).join('; '),
          duration: 4000,
        })
      } else {
        toast({ status: 'success', title: `Updated ${updatedCount} sections`, duration: 2500 })
      }

      onUpdated?.()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsUpdating(false)
    }
  }

  function handleSetCapacity() {
    setIsCapacityOpen(false)
    handleBulkAction('SET_CAPACITY', { capacity: Number(capacityVal) })
  }

  return (
    <Box
      position="fixed"
      bottom={4}
      left={{ base: 4, md: 'calc(50% - 250px)' }}
      right={{ base: 4, md: 'auto' }}
      w={{ base: 'auto', md: '500px' }}
      bg="#0F172A"
      color="white"
      p={3}
      borderRadius="14px"
      shadow="xl"
      zIndex={100}
      border="1px solid #334155"
    >
      <Flex align="center" justify="space-between" gap={2}>
        <HStack spacing={2}>
          <Text fontSize="xs" fontWeight="700">
            {selectedCount} selected
          </Text>
          <Button
            size="xs"
            variant="ghost"
            color="gray.400"
            _hover={{ color: 'white' }}
            onClick={onClear}
            leftIcon={<Icon as={XMarkIcon} boxSize={3} />}
          >
            Clear
          </Button>
        </HStack>

        <HStack spacing={1.5}>
          <Button
            size="xs"
            colorScheme="blue"
            variant="outline"
            leftIcon={<Icon as={LockClosedIcon} boxSize={3} />}
            onClick={() => handleBulkAction('LOCK')}
            isLoading={isUpdating}
            isDisabled={isLocked}
          >
            Lock
          </Button>

          <Button
            size="xs"
            colorScheme="blue"
            variant="outline"
            leftIcon={<Icon as={LockOpenIcon} boxSize={3} />}
            onClick={() => handleBulkAction('UNLOCK')}
            isLoading={isUpdating}
            isDisabled={isLocked}
          >
            Unlock
          </Button>

          <Popover
            isOpen={isCapacityOpen}
            onClose={() => setIsCapacityOpen(false)}
            placement="top"
          >
            <PopoverTrigger>
              <Button
                size="xs"
                colorScheme="blue"
                variant="outline"
                onClick={() => setIsCapacityOpen(true)}
                isDisabled={isLocked}
              >
                Set Capacity
              </Button>
            </PopoverTrigger>
            <PopoverContent bg="#1E293B" color="white" borderColor="#475569" p={2} w="180px">
              <PopoverArrow bg="#1E293B" />
              <PopoverBody p={1}>
                <Text fontSize="10px" color="gray.300" mb={1.5}>New Section Capacity:</Text>
                <Flex gap={1.5}>
                  <NumberInput
                    size="xs"
                    min={1}
                    max={1000}
                    value={capacityVal}
                    onChange={(_, v) => setCapacityVal(v)}
                  >
                    <NumberInputField borderRadius="6px" bg="#0F172A" borderColor="#475569" />
                  </NumberInput>
                  <Button size="xs" colorScheme="blue" onClick={handleSetCapacity} borderRadius="6px">
                    <Icon as={CheckIcon} boxSize={3} />
                  </Button>
                </Flex>
              </PopoverBody>
            </PopoverContent>
          </Popover>

          {selectedCount >= 2 && onOpenMerge && (
            <Button
              size="xs"
              colorScheme="purple"
              leftIcon={<Icon as={ArrowsPointingInIcon} boxSize={3} />}
              onClick={onOpenMerge}
              isDisabled={isLocked}
            >
              Merge
            </Button>
          )}
        </HStack>
      </Flex>
    </Box>
  )
}
