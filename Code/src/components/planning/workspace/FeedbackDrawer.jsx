// src/components/planning/workspace/FeedbackDrawer.jsx
import {
  Drawer, DrawerBody, DrawerCloseButton, DrawerContent, DrawerHeader, DrawerOverlay,
  VStack, HStack, Text, Badge, Divider, Accordion, AccordionItem, AccordionButton,
  AccordionPanel, AccordionIcon, Box, Link, Skeleton, Table, Thead, Tbody, Tr, Th, Td,
} from '@chakra-ui/react';
import { useState, useEffect } from 'react';
import { facultyService } from '../../../services/planning/facultyService';
import { FeedbackPanel } from './FeedbackPanel';
import { FacultyTypeChip } from './FacultyTypeChip';
import { LoadBar } from './LoadBar';
import { formatAvg } from '../../../utils/planning/feedbackFormat';

/**
 * Right Drawer with full faculty feedback details.
 * Tabs: Overall, By term (accordion), By course (table).
 */
export function FeedbackDrawer({ isOpen, onClose, facultyId, facultyName, cycleId, scope }) {
  const isAdmin = scope?.is_admin;

  return (
    <Drawer isOpen={isOpen} onClose={onClose} placement="right" size="lg">
      <DrawerOverlay />
      <DrawerContent>
        <DrawerCloseButton />
        <DrawerHeader borderBottomWidth="1px">
          <VStack align="start" spacing={0}>
            <Text fontSize="md" fontWeight="bold">{facultyName || 'Faculty'}</Text>
            <Text fontSize="xs" color="gray.500">Faculty Feedback</Text>
          </VStack>
        </DrawerHeader>
        <DrawerBody py={4}>
          <VStack align="stretch" spacing={4}>
            <FeedbackPanel facultyId={facultyId} />
            {isAdmin && (
              <Box pt={2}>
                <Link href="/faculty-feedback-dashboard" fontSize="xs" color="blue.500">
                  Open in Faculty Feedback Dashboard →
                </Link>
              </Box>
            )}
            <Text fontSize="2xs" color="gray.400" fontStyle="italic">
              Aggregated end-term scores only. Student comments are not shown.
            </Text>
          </VStack>
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
