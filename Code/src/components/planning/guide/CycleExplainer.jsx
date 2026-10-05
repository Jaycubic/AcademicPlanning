// src/components/planning/guide/CycleExplainer.jsx
import React, { useState } from 'react';
import {
  Card,
  CardBody,
  Heading,
  Text,
  VStack,
  HStack,
  Box,
  Collapse,
  IconButton,
  Button,
  Badge,
} from '@chakra-ui/react';
import { ChevronDownIcon, ChevronUpIcon, BookOpenIcon } from '@heroicons/react/24/outline';
import { CYCLE_EXPLAINER_TEXT } from '../../../utils/planning/helpContent';

const STAGES = [
  { id: 'DRAFT', label: 'Draft' },
  { id: 'DEMAND_READY', label: 'Demand ready' },
  { id: 'SECTIONED', label: 'Sectioned' },
  { id: 'FACULTY_ENTRY', label: 'Faculty entry' },
  { id: 'UNDER_REVIEW', label: 'Under review' },
  { id: 'LOCKED', label: 'Locked' },
];

export function CycleExplainer({ currentStatus = 'DRAFT', onOpenHelp }) {
  const [isOpen, setIsOpen] = useState(() => {
    try {
      return localStorage.getItem('planning.explainer.dismissed') !== 'true';
    } catch {
      return true;
    }
  });

  const toggleOpen = () => {
    setIsOpen((prev) => {
      const next = !prev;
      try {
        if (!next) localStorage.setItem('planning.explainer.dismissed', 'true');
        else localStorage.removeItem('planning.explainer.dismissed');
      } catch {}
      return next;
    });
  };

  const currentIdx = STAGES.findIndex((s) => s.id === currentStatus);

  return (
    <Card variant="outline" bg="white" borderColor="#E2E8F0" borderRadius="12px" my={4}>
      <CardBody>
        <HStack justify="space-between" align="center" cursor="pointer" onClick={toggleOpen}>
          <HStack spacing={2}>
            <Box p={1} bg="blue.50" color="blue.600" borderRadius="6px">
              <BookOpenIcon className="h-4 w-4" />
            </Box>
            <Heading size="xs" color="#1F2937" textTransform="uppercase" letterSpacing="wider">
              What is a planning cycle?
            </Heading>
          </HStack>
          <IconButton
            size="xs"
            variant="ghost"
            icon={isOpen ? <ChevronUpIcon className="h-4 w-4" /> : <ChevronDownIcon className="h-4 w-4" />}
            aria-label="Toggle explanation"
          />
        </HStack>

        <Collapse in={isOpen} animateOpacity>
          <VStack spacing={2} align="stretch" mt={3} fontSize="xs" color="#4B5563" lineHeight="tall">
            <Text>{CYCLE_EXPLAINER_TEXT.p1}</Text>
            <Text>
              <strong>Why a separate cycle per year?</strong> {CYCLE_EXPLAINER_TEXT.p2.replace(/^Why a separate cycle per year\?\s*/, '')}
            </Text>
            <Text>
              <strong>The dropdown at the top ("Planning year")</strong> {CYCLE_EXPLAINER_TEXT.p3.replace(/^The dropdown at the top \("Planning year"\)\s*/, '')}
            </Text>

            {/* Mini 6-stage timeline */}
            <Box py={3} px={2} bg="#F9FAFB" borderRadius="8px" my={2}>
              <Text fontSize="11px" fontWeight="600" color="#6B7280" mb={2}>
                A cycle moves through six stages:
              </Text>
              <HStack spacing={1} flexWrap="wrap" justify="space-between">
                {STAGES.map((stg, i) => {
                  const isCurrent = stg.id === currentStatus;
                  const isPast = currentIdx >= 0 && i < currentIdx;
                  return (
                    <HStack key={stg.id} spacing={1} mb={1}>
                      <Badge
                        fontSize="10px"
                        px={2}
                        py={0.5}
                        borderRadius="4px"
                        colorScheme={isCurrent ? 'blue' : (isPast ? 'green' : 'gray')}
                        variant={isCurrent ? 'solid' : 'subtle'}
                      >
                        {stg.label}
                      </Badge>
                      {i < STAGES.length - 1 && (
                        <Text fontSize="10px" color="#9CA3AF">
                          →
                        </Text>
                      )}
                    </HStack>
                  );
                })}
              </HStack>
            </Box>

            <Text>{CYCLE_EXPLAINER_TEXT.p5}</Text>

            {onOpenHelp && (
              <Box pt={1}>
                <Button size="xs" variant="link" colorScheme="blue" onClick={onOpenHelp}>
                  Read the full guide →
                </Button>
              </Box>
            )}
          </VStack>
        </Collapse>
      </CardBody>
    </Card>
  );
}
