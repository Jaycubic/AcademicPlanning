// src/components/planning/grid/ResplitModal.jsx
import { useState, useEffect } from 'react'
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalFooter, ModalBody, ModalCloseButton,
  Button, FormControl, FormLabel, FormHelperText, NumberInput, NumberInputField,
  NumberInputStepper, NumberIncrementStepper, NumberDecrementStepper,
  Switch, Stack, Text, Alert, AlertIcon, Badge, Flex, HStack, Box,
  useToast, SimpleGrid, Spinner, Tooltip,
} from '@chakra-ui/react'
import { gridService } from '../../../../services/planning/gridService'
import { describeError } from '../../../../utils/planning/describeError'
import { useDebounced } from '../../../../hooks/planning/useDebounced'

export function ResplitModal({
  isOpen,
  onClose,
  offeringId,
  courseCode,
  batch,
  demand = 0,
  initialCapacity = 40,
  onSplitted,
}) {
  const toast = useToast()

  const [capacity, setCapacity] = useState(initialCapacity)
  const [minTailRatio, setMinTailRatio] = useState(0.75)
  const [rememberPolicy, setRememberPolicy] = useState(true)

  const [preview, setPreview] = useState(null)
  const [isPreviewLoading, setIsPreviewLoading] = useState(false)
  const [isApplying, setIsApplying] = useState(false)

  const debouncedCapacity = useDebounced(capacity, 400)
  const debouncedMinTail = useDebounced(minTailRatio, 400)

  useEffect(() => {
    if (initialCapacity) setCapacity(initialCapacity)
  }, [initialCapacity, isOpen])

  // Live preview effect
  useEffect(() => {
    if (!isOpen || !offeringId || !debouncedCapacity) return
    let mounted = true
    async function fetchPreview() {
      setIsPreviewLoading(true)
      try {
        const res = await gridService.resplit(offeringId, {
          capacity: Number(debouncedCapacity),
          min_tail_ratio: debouncedMinTail ? Number(debouncedMinTail) : undefined,
          preview: true,
        })
        if (mounted) {
          setPreview(res?.data ?? res)
        }
      } catch (err) {
        console.error('Failed to get resplit preview', err)
      } finally {
        if (mounted) setIsPreviewLoading(false)
      }
    }
    fetchPreview()
    return () => { mounted = false }
  }, [isOpen, offeringId, debouncedCapacity, debouncedMinTail])

  async function handleApply() {
    if (!offeringId) return
    setIsApplying(true)
    try {
      const res = await gridService.resplit(offeringId, {
        capacity: Number(capacity),
        min_tail_ratio: minTailRatio ? Number(minTailRatio) : undefined,
        preview: false,
        remember_policy: rememberPolicy,
      })
      const count = res?.data?.sections?.length ?? preview?.sizes?.length ?? 'new'
      toast({ status: 'success', title: `Re-split done — ${count} sections created/updated`, duration: 3000 })
      onSplitted?.()
      onClose()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsApplying(false)
    }
  }

  const sizes = preview?.sizes ?? []
  const sectionIds = preview?.section_ids ?? []
  const preserved = preview?.preserved ?? []
  const toPlace = Math.max(0, demand - (preview?.preserved_demand ?? 0))

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" isCentered>
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent borderRadius="16px">
        <ModalHeader fontSize="md" fontWeight="bold">
          Adjust Capacity & Re-split: {courseCode} ({batch})
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <Stack spacing={4}>
            {/* Summary strip */}
            <Flex p={2.5} bg="blue.50" borderRadius="10px" justify="space-between" fontSize="xs" fontWeight="600" color="blue.900">
              <Text>Total Demand: <strong>{demand}</strong></Text>
              <Text>Preserved: <strong>{preview?.preserved_demand ?? 0}</strong></Text>
              <Text>To Place: <strong>{toPlace}</strong></Text>
            </Flex>

            {/* Inputs */}
            <SimpleGrid columns={2} spacing={3}>
              <FormControl isRequired>
                <FormLabel fontSize="xs" fontWeight="600">Target Section Capacity</FormLabel>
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
                <FormLabel fontSize="xs" fontWeight="600">Min Tail Ratio</FormLabel>
                <NumberInput
                  size="sm"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={minTailRatio}
                  onChange={(_, v) => setMinTailRatio(v)}
                  borderRadius="8px"
                >
                  <NumberInputField borderRadius="8px" />
                  <NumberInputStepper>
                    <NumberIncrementStepper />
                    <NumberDecrementStepper />
                  </NumberInputStepper>
                </NumberInput>
              </FormControl>
            </SimpleGrid>

            <FormControl display="flex" alignItems="center">
              <Box flex="1">
                <FormLabel fontSize="xs" fontWeight="600" mb={0}>Remember as course policy</FormLabel>
                <FormHelperText fontSize="10px">
                  Saved as batch + course policy → used by future sectioning runs
                </FormHelperText>
              </Box>
              <Switch
                isChecked={rememberPolicy}
                onChange={(e) => setRememberPolicy(e.target.checked)}
                colorScheme="blue"
              />
            </FormControl>

            {/* Live Preview Box */}
            <Box p={3} border="1px solid #E2E8F0" borderRadius="12px" bg="gray.50">
              <Flex justify="space-between" align="center" mb={2}>
                <Text fontSize="xs" fontWeight="700" color="gray.700">Live Split Preview</Text>
                {isPreviewLoading && <Spinner size="xs" color="blue.500" />}
              </Flex>

              {preview ? (
                <Stack spacing={2}>
                  <Flex align="center" gap={2} wrap="wrap">
                    <Text fontSize="xs" color="gray.500">Section sizes:</Text>
                    {sizes.map((s, idx) => (
                      <Badge key={idx} colorScheme="blue" variant="subtle" fontSize="10px">
                        {s}
                      </Badge>
                    ))}
                  </Flex>

                  <Flex align="center" gap={2} wrap="wrap">
                    <Text fontSize="xs" color="gray.500">Section IDs:</Text>
                    {sectionIds.map((id, idx) => (
                      <Badge key={idx} colorScheme="purple" variant="outline" fontSize="10px" fontFamily="mono">
                        {id}
                      </Badge>
                    ))}
                  </Flex>

                  {preserved.length > 0 && (
                    <Text fontSize="xs" color="gray.600">
                      Preserved ({preserved.length} locked/manual sections): {preserved.map((p) => p.section_id || p.section_pk).join(', ')}
                    </Text>
                  )}

                  <HStack spacing={4} fontSize="xs" color="gray.600" pt={1}>
                    <Text>Create: <strong style={{ color: '#059669' }}>{preview?.to_create ?? sizes.length}</strong></Text>
                    <Text>Update: <strong style={{ color: '#2563EB' }}>{preview?.to_update ?? 0}</strong></Text>
                    <Text>Cancel: <strong style={{ color: '#DC2626' }}>{preview?.to_cancel ?? 0}</strong></Text>
                  </HStack>
                </Stack>
              ) : (
                <Text fontSize="xs" color="gray.400">Computing preview…</Text>
              )}
            </Box>
          </Stack>
        </ModalBody>

        <ModalFooter gap={2}>
          <Button size="sm" variant="ghost" onClick={onClose} isDisabled={isApplying}>
            Cancel
          </Button>
          <Button
            size="sm"
            colorScheme="blue"
            onClick={handleApply}
            isLoading={isApplying}
            borderRadius="8px"
          >
            Apply Split
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
