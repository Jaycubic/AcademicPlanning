// src/components/planning/reports/ExportDialog.jsx
import { useState } from 'react';
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalFooter,
  ModalBody,
  ModalCloseButton,
  Button,
  RadioGroup,
  Radio,
  Stack,
  Checkbox,
  Select,
  Text,
  Box,
  Alert,
  AlertIcon,
  HStack,
  VStack,
  Icon,
} from '@chakra-ui/react';
import {
  ArrowDownTrayIcon,
  CheckCircleIcon,
  DocumentArrowDownIcon,
} from '@heroicons/react/24/outline';
import { JobProgress } from '../../../../components/planning/JobProgress';
import { reportService } from '../../../../services/planning/reportService';
import { downloadBlob } from '../../../../utils/planning/downloadBlob';

export function ExportDialog({
  isOpen,
  onClose,
  cycleId,
  cycle,
  isAdmin = false,
  departments = [],
  exportHook,
}) {
  const [scopeMode, setScopeMode] = useState('FULL'); // 'FULL' | 'PLANNING_ONLY'
  const [filterDept, setFilterDept] = useState(false);
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [isDirectDownloading, setIsDirectDownloading] = useState(false);

  const {
    start,
    state,
    progress,
    filename,
    fileSize,
    download,
    error,
    reset,
    isDownloading,
  } = exportHook;

  async function handleStart() {
    const isDeptScope = !isAdmin || scopeMode === 'PLANNING_ONLY' || filterDept;
    const body = {
      scope: isDeptScope ? 'DEPARTMENT' : 'FULL',
      department_ids: filterDept && selectedDeptId ? [Number(selectedDeptId)] : undefined,
    };
    try {
      await start(body);
    } catch (err) {
      console.error('[ExportDialog] Start export failed:', err);
    }
  }

  async function handleDirectDownload() {
    setIsDirectDownloading(true);
    try {
      const isDeptScope = !isAdmin || scopeMode === 'PLANNING_ONLY' || filterDept;
      const params = {
        scope: isDeptScope ? 'DEPARTMENT' : 'FULL',
        ...(filterDept && selectedDeptId ? { department_ids: selectedDeptId } : {}),
      };
      const { blob, filename: resolvedFilename } = await reportService.downloadDirect(cycleId, params);
      downloadBlob(blob, resolvedFilename || 'Academic_Planning.xlsx');
      handleClose();
    } catch (err) {
      console.error('[ExportDialog] Direct download failed:', err);
    } finally {
      setIsDirectDownloading(false);
    }
  }

  function handleClose() {
    if (state === 'DONE' || state === 'ERROR') {
      reset();
    }
    onClose();
  }

  const isRunning = state === 'RUNNING';
  const isDone = state === 'DONE';

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size="md" isCentered>
      <ModalOverlay bg="blackAlpha.400" backdropFilter="blur(2px)" />
      <ModalContent borderRadius="16px" overflow="hidden">
        <ModalHeader bg="#F8FAFC" borderBottom="1px solid #E2E8F0" fontSize="md" fontWeight="700">
          Export Planning Workbook
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody py={6}>
          {state === 'IDLE' && (
            <VStack spacing={5} align="stretch">
              {isAdmin ? (
                <>
                  <Box>
                    <Text fontSize="xs" fontWeight="700" color="#64748B" textTransform="uppercase" mb={2}>
                      Export Scope
                    </Text>
                    <RadioGroup value={scopeMode} onChange={setScopeMode}>
                      <Stack spacing={3}>
                        <Radio value="FULL" colorScheme="blue">
                          <Box>
                            <Text fontSize="sm" fontWeight="600" color="#1E293B">
                              Full workbook (6 tabs)
                            </Text>
                            <Text fontSize="xs" color="#64748B">
                              Includes Academic Planning, Unique Courses, Summaries, Sufficiency, and Faculty List
                            </Text>
                          </Box>
                        </Radio>
                        <Radio value="PLANNING_ONLY" colorScheme="blue">
                          <Box>
                            <Text fontSize="sm" fontWeight="600" color="#1E293B">
                              Planning sheet only
                            </Text>
                            <Text fontSize="xs" color="#64748B">
                              Includes only the main active sections planning sheet
                            </Text>
                          </Box>
                        </Radio>
                      </Stack>
                    </RadioGroup>
                  </Box>

                  <Box pt={2} borderTop="1px solid #F1F5F9">
                    <Checkbox
                      isChecked={filterDept}
                      onChange={(e) => setFilterDept(e.target.checked)}
                      colorScheme="blue"
                      mb={2}
                    >
                      <Text fontSize="sm" fontWeight="500">
                        Include only department:
                      </Text>
                    </Checkbox>
                    {filterDept && (
                      <Select
                        size="sm"
                        borderRadius="8px"
                        placeholder="Select Department"
                        value={selectedDeptId}
                        onChange={(e) => setSelectedDeptId(e.target.value)}
                      >
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.description || d.name || `Dept ${d.id}`}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Box>
                </>
              ) : (
                <Box bg="#F8FAFC" p={4} borderRadius="12px" border="1px solid #E2E8F0">
                  <Text fontSize="sm" fontWeight="600" color="#1E293B" mb={1}>
                    Your department(s) — Planning sheet
                  </Text>
                  <Text fontSize="xs" color="#64748B">
                    The exported workbook will contain active sections and summary tables scoped strictly to your assigned department(s).
                  </Text>
                </Box>
              )}
            </VStack>
          )}

          {/* Running State with Progress */}
          {isRunning && (
            <VStack spacing={4} py={4}>
              <Text fontSize="sm" fontWeight="600" color="#1E293B">
                Generating Excel workbook...
              </Text>
              <Box w="100%">
                <JobProgress
                  jobType="Building Workbook"
                  progress={progress}
                  status="RUNNING"
                />
              </Box>
              <Text fontSize="xs" color="#94A3B8">
                You can safely close this window; you will be notified when ready.
              </Text>
            </VStack>
          )}

          {/* Success State */}
          {isDone && (
            <VStack spacing={4} align="center" py={4} textAlign="center">
              <Icon as={CheckCircleIcon} boxSize={12} color="green.500" />
              <Box>
                <Text fontSize="md" fontWeight="700" color="#1E293B" mb={1}>
                  Workbook Ready for Download
                </Text>
                <Text fontSize="xs" color="#64748B" fontWeight="500">
                  {filename || 'Academic_Planning.xlsx'}
                  {fileSize ? ` • ${(fileSize / 1024).toFixed(0)} KB` : ''}
                </Text>
              </Box>

              <Button
                colorScheme="blue"
                size="md"
                w="100%"
                leftIcon={<Icon as={ArrowDownTrayIcon} />}
                isLoading={isDownloading}
                onClick={download}
              >
                Download Excel File
              </Button>

              <Text fontSize="11px" color="#94A3B8">
                File download link expires in 24 hours.
              </Text>
            </VStack>
          )}

          {/* Error State */}
          {state === 'ERROR' && (
            <VStack spacing={4} align="stretch" py={2}>
              <Alert status="error" borderRadius="12px" fontSize="sm">
                <AlertIcon />
                <Box>
                  <Text fontWeight="600">Export generation failed</Text>
                  <Text fontSize="xs">
                    {typeof error === 'string' ? error : error?.message || 'An error occurred while compiling the workbook.'}
                  </Text>
                </Box>
              </Alert>
              <Button size="sm" variant="outline" onClick={handleStart}>
                Retry Export
              </Button>
            </VStack>
          )}
        </ModalBody>

        <ModalFooter bg="#F8FAFC" borderTop="1px solid #E2E8F0">
          {state === 'IDLE' && (
            <HStack spacing={3}>
              <Button size="sm" variant="ghost" onClick={handleClose}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="outline"
                colorScheme="blue"
                leftIcon={<Icon as={ArrowDownTrayIcon} />}
                isLoading={isDirectDownloading}
                loadingText="Downloading..."
                onClick={handleDirectDownload}
              >
                Instant Download
              </Button>
              <Button
                size="sm"
                colorScheme="blue"
                leftIcon={<Icon as={DocumentArrowDownIcon} />}
                onClick={handleStart}
              >
                Background Export
              </Button>
            </HStack>
          )}
          {isRunning && (
            <Button size="sm" variant="outline" onClick={handleClose}>
              Run in Background
            </Button>
          )}
          {(isDone || state === 'ERROR') && (
            <Button size="sm" variant="ghost" onClick={handleClose}>
              Close
            </Button>
          )}
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
