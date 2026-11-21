import { useEffect, useState } from 'react'
import PropTypes from 'prop-types'
import {
  Badge,
  Box,
  Button,
  Card,
  CardBody,
  Checkbox,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  IconButton,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  NumberDecrementStepper,
  NumberIncrementStepper,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  Select,
  Text,
  Textarea,
  useToast,
  VStack,
} from '@chakra-ui/react'
import { adminApi } from '../../services/programChangeService'

function calculateApprovalsNeeded(ruleType, poolSize, requiredCount, percent) {
  if (!poolSize || poolSize <= 0) return 1
  let raw = 1
  switch (ruleType) {
    case 'ANY_N':
      raw = Math.min(requiredCount || 1, poolSize)
      break
    case 'ALL':
      raw = poolSize
      break
    case 'PERCENT_AT_LEAST':
      raw = Math.floor((poolSize * (percent || 100) + 99) / 100)
      break
    case 'PERCENT_MORE_THAN':
      raw = Math.min(poolSize, Math.floor((poolSize * (percent || 100)) / 100) + 1)
      break
    default:
      raw = 1
  }
  return Math.max(raw, 1)
}

export default function PolicyStepEditor({ isOpen, onClose, policy, pools = [], onSaved }) {
  const toast = useToast()
  const isEditing = !!policy?.id

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [steps, setSteps] = useState([])
  const [saveBusy, setSaveBusy] = useState(false)

  useEffect(() => {
    if (policy) {
      setName(policy.name || '')
      setDescription(policy.description || '')
      setSteps(
        (policy.steps || []).map((s) => ({
          name: s.name || '',
          poolId: s.poolId || '',
          ruleType: s.ruleType || 'ANY_N',
          requiredCount: s.requiredCount || 1,
          percent: s.percent || 50,
          finalAuthority: !!s.finalAuthority,
          ruleMode:
            s.ruleType === 'ANY_N' && (s.requiredCount === 1 || !s.requiredCount)
              ? 'ONE'
              : s.ruleType === 'ANY_N'
              ? 'AT_LEAST_N'
              : s.ruleType,
        }))
      )
    } else {
      setName('')
      setDescription('')
      // Default to one empty step
      setSteps([
        {
          name: 'Primary Approval',
          poolId: pools[0]?.id || '',
          ruleType: 'ANY_N',
          ruleMode: 'ONE',
          requiredCount: 1,
          percent: 50,
          finalAuthority: false,
        },
      ])
    }
  }, [policy, pools, isOpen])

  // Presets
  const applyPresetSingle = () => {
    setSteps([
      {
        name: 'Single Approver Sign-off',
        poolId: pools[0]?.id || '',
        ruleType: 'ANY_N',
        ruleMode: 'ONE',
        requiredCount: 1,
        percent: 50,
        finalAuthority: false,
      },
    ])
  }

  const applyPresetMajority = () => {
    setSteps([
      {
        name: 'Committee Majority Vote',
        poolId: pools[0]?.id || '',
        ruleType: 'PERCENT_MORE_THAN',
        ruleMode: 'PERCENT_MORE_THAN',
        requiredCount: 1,
        percent: 50,
        finalAuthority: false,
      },
    ])
  }

  const addStep = () => {
    if (steps.length >= 10) {
      toast({ status: 'warning', title: 'Maximum 10 steps allowed' })
      return
    }
    setSteps((prev) => [
      ...prev,
      {
        name: `Step ${prev.length + 1}`,
        poolId: pools[0]?.id || '',
        ruleType: 'ANY_N',
        ruleMode: 'ONE',
        requiredCount: 1,
        percent: 50,
        finalAuthority: false,
      },
    ])
  }

  const removeStep = (index) => {
    if (steps.length <= 1) {
      toast({ status: 'warning', title: 'A policy must have at least 1 step' })
      return
    }
    setSteps((prev) => prev.filter((_, i) => i !== index))
  }

  const moveStep = (index, direction) => {
    const target = index + direction
    if (target < 0 || target >= steps.length) return
    const updated = [...steps]
    const temp = updated[index]
    updated[index] = updated[target]
    updated[target] = temp
    setSteps(updated)
  }

  const updateStepField = (index, field, value) => {
    setSteps((prev) =>
      prev.map((s, i) => {
        if (i !== index) return s
        const updated = { ...s, [field]: value }

        if (field === 'ruleMode') {
          if (value === 'ONE') {
            updated.ruleType = 'ANY_N'
            updated.requiredCount = 1
            updated.percent = null
          } else if (value === 'AT_LEAST_N') {
            updated.ruleType = 'ANY_N'
            updated.requiredCount = Math.max(1, s.requiredCount || 1)
            updated.percent = null
          } else if (value === 'ALL') {
            updated.ruleType = 'ALL'
            updated.requiredCount = null
            updated.percent = null
          } else if (value === 'PERCENT_AT_LEAST' || value === 'PERCENT_MORE_THAN') {
            updated.ruleType = value
            updated.requiredCount = null
            updated.percent = s.percent || 50
          }
        }
        return updated
      })
    )
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (!name.trim()) {
      toast({ status: 'warning', title: 'Policy name is required' })
      return
    }
    if (steps.length === 0 || steps.length > 10) {
      toast({ status: 'warning', title: 'Policy must have between 1 and 10 steps' })
      return
    }

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i]
      if (!s.name.trim()) {
        toast({ status: 'warning', title: `Step ${i + 1} requires a name` })
        return
      }
      if (!s.poolId) {
        toast({ status: 'warning', title: `Step ${i + 1} requires an approver pool` })
        return
      }
    }

    setSaveBusy(true)
    try {
      const payloadSteps = steps.map((s) => ({
        name: s.name.trim(),
        poolId: s.poolId,
        ruleType: s.ruleType,
        requiredCount: s.ruleType === 'ANY_N' ? s.requiredCount || 1 : null,
        percent:
          s.ruleType === 'PERCENT_AT_LEAST' || s.ruleType === 'PERCENT_MORE_THAN'
            ? s.percent || 50
            : null,
        finalAuthority: !!s.finalAuthority,
      }))

      const body = {
        name: name.trim(),
        description: description.trim() || null,
        steps: payloadSteps,
      }

      if (isEditing) {
        await adminApi.updatePolicy(policy.id, body)
        toast({ status: 'success', title: 'Policy updated successfully' })
      } else {
        await adminApi.createPolicy(body)
        toast({ status: 'success', title: 'Policy created successfully' })
      }
      onClose()
      if (onSaved) onSaved()
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || err?.message || 'Failed to save policy',
      })
    } finally {
      setSaveBusy(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent maxW="800px">
        <form onSubmit={handleSave}>
          <ModalHeader>{isEditing ? 'Edit Approval Policy' : 'Create Approval Policy'}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={5} align="stretch">
              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="bold">
                  Policy Name
                </FormLabel>
                <Input
                  placeholder="e.g. Standard Undergraduate Program Change Policy"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                  autoFocus
                />
              </FormControl>

              <FormControl>
                <FormLabel fontSize="sm" fontWeight="bold">
                  Description
                </FormLabel>
                <Textarea
                  placeholder="Describe when this policy is applied..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                />
              </FormControl>

              {/* Preset buttons */}
              <Box bg="gray.50" p={3} borderRadius="lg" borderWidth="1px" borderColor="gray.200">
                <HStack spacing={3}>
                  <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.600">
                    Quick Presets:
                  </Text>
                  <Button size="xs" colorScheme="blue" variant="outline" onClick={applyPresetSingle}>
                    Single approver
                  </Button>
                  <Button size="xs" colorScheme="blue" variant="outline" onClick={applyPresetMajority}>
                    Majority (more than 50%)
                  </Button>
                </HStack>
              </Box>

              {/* Step cards list */}
              <Box>
                <Flex justify="space-between" align="center" mb={3}>
                  <Heading size="xs" textTransform="uppercase" color="gray.600">
                    Approval Steps ({steps.length} of 10)
                  </Heading>
                  <Button size="xs" colorScheme="blue" onClick={addStep} isDisabled={steps.length >= 10}>
                    + Add Step
                  </Button>
                </Flex>

                <VStack spacing={4} align="stretch">
                  {steps.map((step, idx) => {
                    const selectedPool = pools.find((p) => p.id === step.poolId)
                    const poolSize = selectedPool?.memberCount || 0
                    const needed = calculateApprovalsNeeded(
                      step.ruleType,
                      poolSize,
                      step.requiredCount,
                      step.percent
                    )

                    return (
                      <Card
                        key={idx}
                        variant="outline"
                        borderColor="gray.300"
                        borderRadius="lg"
                        bg="white"
                        boxShadow="xs"
                      >
                        <CardBody p={4}>
                          <VStack spacing={3} align="stretch">
                            <Flex justify="space-between" align="center">
                              <HStack spacing={2}>
                                <Badge colorScheme="blue">Step {idx + 1}</Badge>
                                <Input
                                  size="sm"
                                  fontWeight="bold"
                                  value={step.name}
                                  placeholder="Step Name"
                                  onChange={(e) => updateStepField(idx, 'name', e.target.value)}
                                  maxW="250px"
                                />
                              </HStack>
                              <HStack spacing={1}>
                                <IconButton
                                  size="xs"
                                  aria-label="Move Up"
                                  icon={<span>▲</span>}
                                  isDisabled={idx === 0}
                                  onClick={() => moveStep(idx, -1)}
                                />
                                <IconButton
                                  size="xs"
                                  aria-label="Move Down"
                                  icon={<span>▼</span>}
                                  isDisabled={idx === steps.length - 1}
                                  onClick={() => moveStep(idx, 1)}
                                />
                                <IconButton
                                  size="xs"
                                  colorScheme="red"
                                  variant="ghost"
                                  aria-label="Delete step"
                                  icon={<span>✕</span>}
                                  onClick={() => removeStep(idx)}
                                />
                              </HStack>
                            </Flex>

                            <HStack spacing={4} wrap="wrap">
                              <FormControl isRequired flex="1" minW="200px">
                                <FormLabel fontSize="xs" fontWeight="bold">
                                  Approver Pool
                                </FormLabel>
                                <Select
                                  size="sm"
                                  value={step.poolId}
                                  onChange={(e) => updateStepField(idx, 'poolId', e.target.value)}
                                >
                                  {pools.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name} ({p.memberCount} members)
                                    </option>
                                  ))}
                                </Select>
                              </FormControl>

                              <FormControl isRequired flex="1" minW="220px">
                                <FormLabel fontSize="xs" fontWeight="bold">
                                  Rule
                                </FormLabel>
                                <Select
                                  size="sm"
                                  value={step.ruleMode}
                                  onChange={(e) => updateStepField(idx, 'ruleMode', e.target.value)}
                                >
                                  <option value="ONE">One approver is enough</option>
                                  <option value="AT_LEAST_N">At least N approvers</option>
                                  <option value="ALL">All approvers</option>
                                  <option value="PERCENT_AT_LEAST">At least X % of approvers</option>
                                  <option value="PERCENT_MORE_THAN">More than X % of approvers</option>
                                </Select>
                              </FormControl>

                              {step.ruleMode === 'AT_LEAST_N' && (
                                <FormControl w="110px">
                                  <FormLabel fontSize="xs" fontWeight="bold">
                                    Count (N)
                                  </FormLabel>
                                  <NumberInput
                                    size="sm"
                                    min={1}
                                    max={100}
                                    value={step.requiredCount}
                                    onChange={(_, val) => updateStepField(idx, 'requiredCount', val || 1)}
                                  >
                                    <NumberInputField />
                                    <NumberInputStepper>
                                      <NumberIncrementStepper />
                                      <NumberDecrementStepper />
                                    </NumberInputStepper>
                                  </NumberInput>
                                </FormControl>
                              )}

                              {(step.ruleMode === 'PERCENT_AT_LEAST' ||
                                step.ruleMode === 'PERCENT_MORE_THAN') && (
                                <FormControl w="110px">
                                  <FormLabel fontSize="xs" fontWeight="bold">
                                    Percent (%)
                                  </FormLabel>
                                  <NumberInput
                                    size="sm"
                                    min={1}
                                    max={100}
                                    value={step.percent}
                                    onChange={(_, val) => updateStepField(idx, 'percent', val || 50)}
                                  >
                                    <NumberInputField />
                                    <NumberInputStepper>
                                      <NumberIncrementStepper />
                                      <NumberDecrementStepper />
                                    </NumberInputStepper>
                                  </NumberInput>
                                </FormControl>
                              )}
                            </HStack>

                            <Checkbox
                              size="sm"
                              colorScheme="purple"
                              isChecked={step.finalAuthority}
                              onChange={(e) => updateStepField(idx, 'finalAuthority', e.target.checked)}
                            >
                              <Text fontSize="xs" fontWeight="medium">
                                This step makes the final decision (one vote decides)
                              </Text>
                            </Checkbox>

                            {/* Live preview sentence */}
                            <Box bg="blue.50" px={3} py={1.5} borderRadius="md">
                              <Text fontSize="xs" color="blue.800">
                                Pool has {poolSize} {poolSize === 1 ? 'person' : 'people'} →{' '}
                                <strong>{needed} {needed === 1 ? 'approval' : 'approvals'} needed</strong>
                              </Text>
                            </Box>
                          </VStack>
                        </CardBody>
                      </Card>
                    )
                  })}
                </VStack>
              </Box>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              colorScheme="blue"
              isLoading={saveBusy}
              isDisabled={!name.trim() || steps.length === 0}
            >
              {isEditing ? 'Save Policy' : 'Create Policy'}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  )
}

PolicyStepEditor.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  policy: PropTypes.object,
  pools: PropTypes.array,
  onSaved: PropTypes.func,
}
