// Code/src/components/planning/console/DirectGenerateCard.jsx
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Flex,
  Text,
  Button,
  VStack,
  HStack,
  Badge,
  Icon,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  useDisclosure,
  useToast,
  SimpleGrid,
  Spinner,
} from '@chakra-ui/react';
import {
  SparklesIcon,
  ArrowRightIcon,
  TableCellsIcon,
  ExclamationTriangleIcon,
  CheckCircleIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { generationService } from '../../../services/planning/generationService';
import { describeError } from '../../../utils/planning/describeError';

/**
 * Single prominent action card for plan generation on Planning Console (§7).
 * Replaces the multi-card queue pipeline with a direct, single-command Generate Plan action.
 */
export function DirectGenerateCard({ cycle, isLocked, onGenerated }) {
  const navigate = useNavigate();
  const toast = useToast();
  const regenModal = useDisclosure();

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorDetails, setErrorDetails] = useState(null);

  const cycleStatus = cycle?.status || 'DRAFT';
  const isDraft = cycleStatus === 'DRAFT';
  const isGenerated = ['SECTIONED', 'FACULTY_ENTRY', 'UNDER_REVIEW', 'LOCKED'].includes(cycleStatus);
  const canRegenerate = isGenerated && !isLocked && cycleStatus !== 'LOCKED';

  async function handleExecuteGeneration() {
    if (!cycle?.id) return;
    setIsGenerating(true);
    setErrorDetails(null);

    try {
      const res = await generationService.generate(cycle.id);
      const data = res?.data || res;

      toast({
        status: 'success',
        title: 'Plan Generated Successfully',
        description: `Created ${data.sections_count || data.section_rows || ''} sections for ${cycle.academic_year}. Opening Planning Grid...`,
        duration: 4000,
      });

      onGenerated?.();

      // Direct navigation to Planning Grid per §7.4
      navigate(`/planning/grid?cycle=${cycle.id}`);
    } catch (err) {
      const desc = describeError(err);
      setErrorDetails({
        title: desc.title || 'Generation Failed',
        description: desc.description || err.message || 'An unexpected error occurred during generation.',
        code: err.code || 'GENERATION_ERROR',
      });
      toast({
        status: 'error',
        title: desc.title || 'Generation Failed',
        description: desc.description,
        duration: 8000,
        isClosable: true,
      });
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <Box
      bg="white"
      border="1px solid #E2E8F0"
      borderRadius="16px"
      p={6}
      shadow="sm"
      mb={6}
    >
      <Flex
        direction={{ base: 'column', md: 'row' }}
        justify="space-between"
        align={{ base: 'flex-start', md: 'center' }}
        gap={4}
      >
        <Box flex="1">
          <HStack spacing={3} mb={1}>
            <Text fontSize="xl" fontWeight="bold" color="#1E293B">
              {isDraft ? 'Generate Academic Plan' : 'Plan Generation & Workspace'}
            </Text>
            <Badge
              colorScheme={isDraft ? 'blue' : 'green'}
              px={2.5}
              py={0.5}
              borderRadius="full"
              fontSize="xs"
              fontWeight="semibold"
            >
              {cycleStatus}
            </Badge>
          </HStack>
          <Text fontSize="sm" color="#64748B">
            {isDraft
              ? `One-click generation for ${cycle?.academic_year || 'this cycle'}. The system compiles curriculum rules, calculates student demand, applies copy-forward cohorts, and determines optimal section sizes.`
              : `Academic plan for ${cycle?.academic_year} has been generated. Open the Planning Grid to inspect, batch-edit, or re-section.`}
          </Text>
        </Box>

        <HStack spacing={3}>
          {isGenerated && (
            <Button
              colorScheme="blue"
              size="lg"
              leftIcon={<Icon as={TableCellsIcon} boxSize={5} />}
              rightIcon={<Icon as={ArrowRightIcon} boxSize={4} />}
              onClick={() => navigate(`/planning/grid?cycle=${cycle.id}`)}
              borderRadius="10px"
              fontWeight="semibold"
            >
              Open Planning Grid
            </Button>
          )}

          {isDraft && (
            <Button
              colorScheme="blue"
              size="lg"
              leftIcon={<Icon as={SparklesIcon} boxSize={5} />}
              isLoading={isGenerating}
              loadingText="Generating Plan..."
              onClick={handleExecuteGeneration}
              borderRadius="10px"
              fontWeight="semibold"
              px={6}
            >
              Generate Plan
            </Button>
          )}

          {canRegenerate && (
            <Button
              variant="outline"
              colorScheme="red"
              size="md"
              leftIcon={<Icon as={ArrowPathIcon} boxSize={4} />}
              onClick={regenModal.onOpen}
              borderRadius="10px"
            >
              Regenerate Plan
            </Button>
          )}
        </HStack>
      </Flex>

      {/* In-Flight Generation Banner */}
      {isGenerating && (
        <Alert status="info" borderRadius="10px" mt={4} py={3}>
          <Spinner size="sm" mr={3} color="blue.500" />
          <Box flex="1">
            <AlertTitle fontSize="sm" fontWeight="semibold">
              Generating plan for {cycle?.academic_year}...
            </AlertTitle>
            <AlertDescription fontSize="xs" color="#64748B">
              Running direct deterministic engine: processing curriculum rules, student demand, copy-forward cohorts, and section letters.
            </AlertDescription>
          </Box>
        </Alert>
      )}

      {/* Error Banner */}
      {errorDetails && (
        <Alert status="error" borderRadius="10px" mt={4} py={3}>
          <AlertIcon boxSize="18px" />
          <Box flex="1">
            <AlertTitle fontSize="sm" fontWeight="semibold">
              {errorDetails.title}
            </AlertTitle>
            <AlertDescription fontSize="xs">
              {errorDetails.description}
            </AlertDescription>
          </Box>
        </Alert>
      )}

      {/* Regeneration Confirmation Modal */}
      <Modal isOpen={regenModal.isOpen} onClose={regenModal.onClose} isCentered>
        <ModalOverlay backdropFilter="blur(2px)" />
        <ModalContent borderRadius="16px">
          <ModalHeader>
            <HStack spacing={2}>
              <Icon as={ExclamationTriangleIcon} boxSize={6} color="red.500" />
              <Text fontSize="lg" fontWeight="bold">Confirm Plan Regeneration</Text>
            </HStack>
          </ModalHeader>
          <ModalBody>
            <Text fontSize="sm" color="#475569" mb={3}>
              Regenerating will rebuild sections and capacities for <strong>{cycle?.academic_year}</strong> based on latest curriculum rules and demand.
            </Text>
            <Alert status="warning" borderRadius="8px" fontSize="xs">
              <AlertIcon />
              Unlocked sections will be refreshed. Manually locked sections will be preserved.
            </Alert>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={regenModal.onClose}>
              Cancel
            </Button>
            <Button
              colorScheme="red"
              onClick={() => {
                regenModal.onClose();
                handleExecuteGeneration();
              }}
            >
              Regenerate Now
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}
