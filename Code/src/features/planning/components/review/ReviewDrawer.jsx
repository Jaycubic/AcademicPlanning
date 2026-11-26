// src/components/planning/review/ReviewDrawer.jsx
import {
  Drawer, DrawerBody, DrawerCloseButton, DrawerContent, DrawerHeader, DrawerOverlay, DrawerFooter,
  VStack, HStack, Text, Button, Tabs, TabList, Tab, TabPanels, TabPanel,
  Divider, useDisclosure,
} from '@chakra-ui/react';
import { useState, useEffect } from 'react';
import { StatusChip } from '../../../../components/planning/StatusChip';
import { ReviewSectionsTab } from './ReviewSectionsTab';
import { ReviewFindingsTab } from './ReviewFindingsTab';
import { ReviewLoadTab } from './ReviewLoadTab';
import { ReturnModal } from './ReturnModal';
import { ApproveDialog } from './ApproveDialog';

/**
 * Full-screen drawer for reviewing a single department's submission.
 */
export function ReviewDrawer({
  isOpen,
  onClose,
  submission,
  cycleId,
  cycle,
  scope,
  isAdmin,
  onReturn,
  onApprove,
  nextDepartment,
  onReviewNext,
  isActioning,
}) {
  const returnModal = useDisclosure();
  const approveDialog = useDisclosure();

  if (!submission) return null;

  const canAct = submission.status === 'SUBMITTED';
  const dept = submission.department_name;
  const hod = submission.hod_name;
  const workload = cycle?.workload_credits_per_faculty ?? 12;

  return (
    <>
      <Drawer isOpen={isOpen} onClose={onClose} placement="right" size="full">
        <DrawerOverlay />
        <DrawerContent>
          <DrawerCloseButton />
          <DrawerHeader borderBottomWidth="1px">
            <HStack spacing={4} align="center">
              <VStack align="start" spacing={0}>
                <Text fontSize="lg" fontWeight="bold">{dept}</Text>
                <HStack spacing={2}>
                  <Text fontSize="sm" color="gray.500">{submission.school_name}</Text>
                  {hod && <Text fontSize="sm" color="gray.500">· HOD: {hod}</Text>}
                </HStack>
              </VStack>
              <StatusChip kind="submission" status={submission.status} />
            </HStack>
          </DrawerHeader>

          <DrawerBody p={4} overflowY="auto">
            <Tabs variant="line" colorScheme="blue" isLazy>
              <TabList>
                <Tab fontSize="sm">Sections</Tab>
                <Tab fontSize="sm">Findings</Tab>
                <Tab fontSize="sm">Faculty Load</Tab>
                <Tab fontSize="sm">Remarks</Tab>
              </TabList>
              <TabPanels>
                <TabPanel px={0}>
                  <ReviewSectionsTab
                    cycleId={cycleId}
                    departmentId={submission.department_id}
                    cycle={cycle}
                    scope={scope}
                    submission={submission}
                  />
                </TabPanel>
                <TabPanel px={0}>
                  <ReviewFindingsTab
                    cycleId={cycleId}
                    departmentId={submission.department_id}
                  />
                </TabPanel>
                <TabPanel px={0}>
                  <ReviewLoadTab
                    cycleId={cycleId}
                    departmentId={submission.department_id}
                    workload={workload}
                  />
                </TabPanel>
                <TabPanel px={0}>
                  <RemarksTab cycleId={cycleId} departmentId={submission.department_id} />
                </TabPanel>
              </TabPanels>
            </Tabs>
          </DrawerBody>

          <DrawerFooter borderTopWidth="1px" gap={3}>
            <Button variant="ghost" onClick={onClose}>Close</Button>
            {nextDepartment && (
              <Button variant="outline" size="sm" onClick={onReviewNext}>
                Review next awaiting →
              </Button>
            )}
            <Button
              colorScheme="red"
              variant="outline"
              isDisabled={!canAct}
              onClick={returnModal.onOpen}
              isLoading={isActioning === 'return'}
            >
              Return to HOD
            </Button>
            <Button
              colorScheme="green"
              isDisabled={!canAct}
              onClick={approveDialog.onOpen}
              isLoading={isActioning === 'approve'}
            >
              Approve
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      <ReturnModal
        isOpen={returnModal.isOpen}
        onClose={returnModal.onClose}
        departmentName={dept}
        isLoading={isActioning === 'return'}
        onReturn={async (note) => {
          await onReturn(submission.department_id, note);
          returnModal.onClose();
          onClose();
        }}
      />

      <ApproveDialog
        isOpen={approveDialog.isOpen}
        onClose={approveDialog.onClose}
        cycleId={cycleId}
        departmentId={submission.department_id}
        departmentName={dept}
        isAdmin={isAdmin}
        isLoading={isActioning === 'approve'}
        nextDepartment={nextDepartment}
        onReviewNext={onReviewNext}
        onApprove={async ({ note, force, forceReason }) => {
          await onApprove(submission.department_id, { note, force, force_reason: forceReason });
          approveDialog.onClose();
          onClose();
        }}
      />
    </>
  );
}

// Simple remarks list tab
function RemarksTab({ cycleId, departmentId }) {
  const [rows, setRows] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!cycleId || !departmentId) return;
    setIsLoading(true);
    import('../../../../services/planning/gridService').then(({ gridService }) =>
      gridService.listSections(cycleId, { department_id: departmentId, has_remark: 'true', limit: 200 })
    )
      .then((res) => setRows(res?.data ?? []))
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, [cycleId, departmentId]);

  return (
    <VStack align="stretch" spacing={2}>
      {rows.map((r) => (
        <HStack
          key={r.section_pk}
          p={3}
          bg="gray.50"
          borderRadius="md"
          align="start"
          spacing={3}
        >
          <VStack align="start" spacing={0} minW="120px">
            <Text fontSize="xs" fontWeight="semibold">{r.course_code}</Text>
            <Text fontSize="xs" color="gray.500">{r.section_id}</Text>
          </VStack>
          <Text fontSize="sm" color="gray.700">{r.remark}</Text>
        </HStack>
      ))}
      {!isLoading && rows.length === 0 && (
        <Text fontSize="sm" color="gray.400" textAlign="center" py={4}>No remarks</Text>
      )}
    </VStack>
  );
}

