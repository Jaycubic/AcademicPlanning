// src/components/planning/grid/OfferingEditModal.jsx
import { useState, useEffect } from 'react'
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalFooter, ModalBody, ModalCloseButton,
  Button, FormControl, FormLabel, FormHelperText, Select, Switch,
  NumberInput, NumberInputField, NumberInputStepper, NumberIncrementStepper, NumberDecrementStepper,
  Stack, Text, Alert, AlertIcon, useToast, SimpleGrid, Box,
} from '@chakra-ui/react'
import { gridService } from '../../../../services/planning/gridService'
import { lookupService } from '../../../../services/planning/lookupService'
import { describeError } from '../../../../utils/planning/describeError'

const ATTRIBUTES = [
  { value: '', label: 'None' },
  { value: 'Core', label: 'Core' },
  { value: 'Elective', label: 'Elective' },
  { value: 'Foundation Core', label: 'Foundation Core' },
  { value: 'Capstone', label: 'Capstone' },
]

export function OfferingEditModal({
  isOpen,
  onClose,
  offering,
  onSaved,
}) {
  const toast = useToast()

  const [departments, setDepartments] = useState([])
  const [schools, setSchools] = useState([])
  const [areas, setAreas] = useState([])

  const [selectedDept, setSelectedDept] = useState('')
  const [selectedSchool, setSelectedSchool] = useState('')
  const [selectedArea, setSelectedArea] = useState('')
  const [attribute, setAttribute] = useState('')
  const [credits, setCredits] = useState(3)
  const [courseCapacity, setCourseCapacity] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [isSaving, setIsSaving] = useState(false)

  // Load lookups
  useEffect(() => {
    let mounted = true
    async function loadLookups() {
      try {
        const [depts, schs, ars] = await Promise.all([
          lookupService.departments(),
          lookupService.schools(),
          lookupService.areas(),
        ])
        if (mounted) {
          setDepartments(depts || [])
          setSchools(schs || [])
          setAreas(ars || [])
        }
      } catch (err) {
        console.error('Failed to load lookups', err)
      }
    }
    loadLookups()
    return () => { mounted = false }
  }, [])

  // Populate from offering
  useEffect(() => {
    if (!offering) return
    setSelectedDept(offering.department || '')
    setSelectedSchool(offering.school || '')
    setSelectedArea(offering.area || '')
    setAttribute(offering.attribute || '')
    setCredits(offering.credits ?? 3)
    setCourseCapacity(offering.course_capacity ?? '')
    setIsActive(offering.status !== 'CANCELLED')
  }, [offering, isOpen])

  function handleDeptChange(deptName) {
    setSelectedDept(deptName)
    const dept = departments.find((d) => d.name === deptName)
    if (dept?.school_id) {
      const sch = schools.find((s) => s.id === dept.school_id)
      if (sch) setSelectedSchool(sch.name)
    }
  }

  const creditsChanged = offering && Number(credits) !== Number(offering.credits)

  async function handleSave(e) {
    e?.preventDefault()
    if (!offering?.id) return

    setIsSaving(true)
    try {
      const payload = {
        department: selectedDept || null,
        school: selectedSchool || null,
        area: selectedArea || null,
        attribute: attribute || null,
        credits: Number(credits),
        course_capacity: courseCapacity ? Number(courseCapacity) : null,
        status: isActive ? 'ACTIVE' : 'CANCELLED',
      }

      const res = await gridService.patchOffering(offering.id, payload)
      toast({ status: 'success', title: 'Course offering updated', duration: 2500 })
      onSaved?.(res?.data ?? res)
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
          Edit Course Offering: {offering?.course_code} ({offering?.batch})
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <Stack spacing={4}>
            {creditsChanged && (
              <Alert status="warning" borderRadius="10px" fontSize="xs">
                <AlertIcon />
                Credits changed from {offering.credits} to {credits}. Faculty credit splits on existing sections may need review.
              </Alert>
            )}

            <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={3}>
              <FormControl isRequired>
                <FormLabel fontSize="xs" fontWeight="600">Department</FormLabel>
                <Select
                  size="sm"
                  value={selectedDept}
                  onChange={(e) => handleDeptChange(e.target.value)}
                  borderRadius="8px"
                >
                  <option value="">Select department...</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.name}>{d.name}</option>
                  ))}
                </Select>
              </FormControl>

              <FormControl>
                <FormLabel fontSize="xs" fontWeight="600">School (auto-filled)</FormLabel>
                <Select
                  size="sm"
                  value={selectedSchool}
                  onChange={(e) => setSelectedSchool(e.target.value)}
                  borderRadius="8px"
                >
                  <option value="">Select school...</option>
                  {schools.map((s) => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                </Select>
              </FormControl>
            </SimpleGrid>

            <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={3}>
              <FormControl>
                <FormLabel fontSize="xs" fontWeight="600">Academic Area</FormLabel>
                <Select
                  size="sm"
                  value={selectedArea}
                  onChange={(e) => setSelectedArea(e.target.value)}
                  borderRadius="8px"
                >
                  <option value="">Select area...</option>
                  {areas.map((a) => {
                    const val = a.name || a.area_name || a.id
                    return <option key={val} value={val}>{val}</option>
                  })}
                </Select>
              </FormControl>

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
            </SimpleGrid>

            <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={3}>
              <FormControl isRequired>
                <FormLabel fontSize="xs" fontWeight="600">Course Credits</FormLabel>
                <NumberInput
                  size="sm"
                  min={0.5}
                  max={12}
                  step={0.5}
                  value={credits}
                  onChange={(_, v) => setCredits(v)}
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
                <FormLabel fontSize="xs" fontWeight="600">Course-Level Capacity Override</FormLabel>
                <NumberInput
                  size="sm"
                  min={1}
                  max={2000}
                  value={courseCapacity}
                  onChange={(_, v) => setCourseCapacity(v)}
                  borderRadius="8px"
                >
                  <NumberInputField placeholder="e.g. 30" borderRadius="8px" />
                </NumberInput>
                <FormHelperText fontSize="10px">Sets course policy and flags needs_resection</FormHelperText>
              </FormControl>
            </SimpleGrid>

            <FormControl display="flex" alignItems="center">
              <Box flex="1">
                <FormLabel fontSize="xs" fontWeight="600" mb={0}>Active Offering</FormLabel>
                <FormHelperText fontSize="10px">Disabling marks offering and sections as CANCELLED</FormHelperText>
              </Box>
              <Switch
                isChecked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                colorScheme="blue"
              />
            </FormControl>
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
            Save Offering
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
