// src/components/planning/console/ImportTab.jsx
import { useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Box, Flex, Text, Button, FormControl, FormLabel, FormHelperText,
  Input, Switch, Alert, AlertIcon, AlertTitle, AlertDescription,
  Table, Thead, Tbody, Tr, Th, Td, Badge, Icon, useToast, HStack,
  SimpleGrid,
} from '@chakra-ui/react'
import { ArrowUpTrayIcon, DocumentTextIcon, ChartBarIcon } from '@heroicons/react/24/outline'
import { JobProgress } from '../../../../components/planning/JobProgress'
import { pipelineService } from '../../../../services/planning/pipelineService'
import { usePlanningJob } from '../../../../hooks/planning/usePlanningJob'
import { describeError } from '../../../../utils/planning/describeError'

export function ImportTab({ cycle }) {
  const navigate = useNavigate()
  const toast = useToast()
  const fileInputRef = useRef(null)

  const [file, setFile] = useState(null)
  const [academicYear, setAcademicYear] = useState(
    cycle?.academic_year ? `${cycle.academic_year} (XLSX BASELINE)` : 'AY 2026-27 (XLSX BASELINE)'
  )
  const [annexureAY, setAnnexureAY] = useState(cycle?.annexure_academic_year || '2026-27')
  const [isBaseline, setIsBaseline] = useState(true)
  const [importResult, setImportResult] = useState(null)

  const { startJob, jobId, status, progress, error, isRunning } = usePlanningJob({
    onDone: (res) => {
      const data = res?.data ?? res
      setImportResult(data)
      toast({ status: 'success', title: 'XLSX import completed', duration: 4000 })
    },
  })

  function handleFileSelect(e) {
    const selected = e.target.files?.[0]
    if (!selected) return

    if (!selected.name.endsWith('.xlsx')) {
      toast({ status: 'error', title: 'Invalid file format. Please upload an .xlsx Excel file.', duration: 4000 })
      return
    }

    if (selected.size > 10 * 1024 * 1024) {
      toast({ status: 'error', title: 'File size exceeds 10 MB limit.', duration: 4000 })
      return
    }

    setFile(selected)
  }

  async function handleUpload() {
    if (!file) return

    const formData = new FormData()
    formData.append('file', file)
    formData.append('academic_year', academicYear.trim())
    formData.append('annexure_academic_year', annexureAY.trim())
    formData.append('is_baseline', isBaseline ? 'true' : 'false')

    try {
      const res = await pipelineService.importXlsx(formData)
      const jId = res?.data?.job_id ?? res?.job_id
      if (jId) {
        startJob(jId)
      } else {
        setImportResult(res?.data ?? res)
        toast({ status: 'success', title: 'XLSX import completed', duration: 3000 })
      }
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    }
  }

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={6} shadow="xs">
      <Box mb={4}>
        <Text fontWeight="700" fontSize="md" color="gray.800">Import Excel Baseline Plan</Text>
        <Text fontSize="xs" color="gray.500">
          Upload a legacy or golden-copy Excel plan to compute parity statistics or bootstrap cycles.
        </Text>
      </Box>

      <Alert status="warning" borderRadius="12px" mb={5} fontSize="xs">
        <AlertIcon />
        Never import an Excel baseline into an active planning cycle&apos;s academic year. Use distinct baseline labels.
      </Alert>

      {/* Drag & Drop zone */}
      <Box
        border="2px dashed"
        borderColor={file ? 'blue.400' : 'gray.200'}
        bg={file ? 'blue.50' : 'gray.50'}
        borderRadius="14px"
        p={8}
        textAlign="center"
        cursor="pointer"
        onClick={() => fileInputRef.current?.click()}
        mb={5}
        transition="all 0.2s"
        _hover={{ borderColor: 'blue.400', bg: 'blue.50' }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx"
          style={{ display: 'none' }}
          onChange={handleFileSelect}
        />
        <Icon as={ArrowUpTrayIcon} boxSize={8} color="blue.500" mb={2} />
        {file ? (
          <Box>
            <Text fontWeight="bold" fontSize="sm" color="blue.900">{file.name}</Text>
            <Text fontSize="xs" color="gray.500">{(file.size / (1024 * 1024)).toFixed(2)} MB &bull; Click to change</Text>
          </Box>
        ) : (
          <Box>
            <Text fontWeight="600" fontSize="sm" color="gray.700">
              Click or drag an Excel plan (.xlsx) here
            </Text>
            <Text fontSize="xs" color="gray.500">Maximum file size: 10 MB</Text>
          </Box>
        )}
      </Box>

      {/* Config Fields */}
      <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4} mb={5}>
        <FormControl isRequired>
          <FormLabel fontSize="sm" fontWeight="600">Target Academic Year</FormLabel>
          <Input
            size="sm"
            value={academicYear}
            onChange={(e) => setAcademicYear(e.target.value)}
            borderRadius="8px"
          />
          <FormHelperText fontSize="xs">Label assigned to the imported cycle</FormHelperText>
        </FormControl>

        <FormControl isRequired>
          <FormLabel fontSize="sm" fontWeight="600">Annexure Academic Year</FormLabel>
          <Input
            size="sm"
            value={annexureAY}
            onChange={(e) => setAnnexureAY(e.target.value)}
            borderRadius="8px"
          />
          <FormHelperText fontSize="xs">Used for student ledger parity mapping</FormHelperText>
        </FormControl>
      </SimpleGrid>

      <FormControl display="flex" alignItems="center" mb={6}>
        <Box flex="1">
          <FormLabel fontSize="sm" fontWeight="600" mb={0}>
            Import as baseline (locked, read-only golden copy)
          </FormLabel>
          <FormHelperText fontSize="xs">
            Baseline cycles are locked against edits and serve as ground-truth for parity reports
          </FormHelperText>
        </Box>
        <Switch
          isChecked={isBaseline}
          onChange={(e) => setIsBaseline(e.target.checked)}
          colorScheme="blue"
        />
      </FormControl>

      <Button
        size="sm"
        colorScheme="blue"
        leftIcon={<Icon as={ArrowUpTrayIcon} boxSize={4} />}
        onClick={handleUpload}
        isLoading={isRunning}
        isDisabled={!file}
        borderRadius="8px"
        mb={4}
      >
        Upload & Process Plan
      </Button>

      {/* Job Progress */}
      {jobId && (
        <Box mb={5}>
          <JobProgress
            jobType="Processing XLSX Plan"
            progress={progress}
            status={status}
            error={error}
          />
        </Box>
      )}

      {/* Import Result Table */}
      {importResult && (
        <Box mt={4} border="1px solid #E2E8F0" borderRadius="12px" p={4} bg="gray.50">
          <Flex justify="space-between" align="center" mb={3} flexWrap="wrap" gap={2}>
            <Text fontWeight="bold" fontSize="sm" color="gray.800">Import Summary</Text>
            <Button
              size="xs"
              colorScheme="purple"
              rightIcon={<Icon as={ChartBarIcon} boxSize={3.5} />}
              onClick={() => navigate(`/planning/reports?tab=parity&cycle=${importResult.cycle_id || cycle?.id}`)}
            >
              Open Parity Report
            </Button>
          </Flex>

          <SimpleGrid columns={{ base: 2, sm: 4 }} spacing={3} mb={3}>
            <Box p={2.5} bg="white" borderRadius="8px" border="1px solid #E2E8F0">
              <Text fontSize="10px" color="gray.500">Rows Read</Text>
              <Text fontSize="md" fontWeight="bold">{importResult.rows_read ?? importResult.total_rows ?? 0}</Text>
            </Box>
            <Box p={2.5} bg="white" borderRadius="8px" border="1px solid #E2E8F0">
              <Text fontSize="10px" color="gray.500">Offerings</Text>
              <Text fontSize="md" fontWeight="bold">{importResult.offerings ?? 0}</Text>
            </Box>
            <Box p={2.5} bg="white" borderRadius="8px" border="1px solid #E2E8F0">
              <Text fontSize="10px" color="gray.500">Sections</Text>
              <Text fontSize="md" fontWeight="bold">{importResult.sections ?? 0}</Text>
            </Box>
            <Box p={2.5} bg="white" borderRadius="8px" border="1px solid #E2E8F0">
              <Text fontSize="10px" color="gray.500">Missing Section IDs</Text>
              <Text fontSize="md" fontWeight="bold" color={importResult.rows_without_section_id > 0 ? 'orange.600' : 'gray.800'}>
                {importResult.rows_without_section_id ?? 0}
              </Text>
            </Box>
          </SimpleGrid>

          <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={3}>
            <Box p={2.5} bg="white" borderRadius="8px" border="1px solid #E2E8F0">
              <Text fontSize="10px" color="gray.500">Blank Capacity</Text>
              <Text fontSize="sm" fontWeight="semibold">{importResult.blank_capacity ?? 0}</Text>
            </Box>
            <Box p={2.5} bg="white" borderRadius="8px" border="1px solid #E2E8F0">
              <Text fontSize="10px" color="gray.500">Unresolved Course Owners</Text>
              <Text fontSize="sm" fontWeight="semibold" color={importResult.unresolved_owner > 0 ? 'red.600' : 'gray.800'}>
                {importResult.unresolved_owner ?? 0}
              </Text>
            </Box>
            <Box p={2.5} bg="white" borderRadius="8px" border="1px solid #E2E8F0">
              <Text fontSize="10px" color="gray.500">Unlinked Distinct Faculty</Text>
              <Text fontSize="sm" fontWeight="semibold">{importResult.unlinked_faculty_distinct ?? 0}</Text>
            </Box>
          </SimpleGrid>
        </Box>
      )}
    </Box>
  )
}
