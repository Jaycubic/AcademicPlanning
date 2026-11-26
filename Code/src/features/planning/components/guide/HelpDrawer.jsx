// src/components/planning/guide/HelpDrawer.jsx
import React, { useMemo } from 'react';
import {
  Drawer,
  DrawerOverlay,
  DrawerContent,
  DrawerHeader,
  DrawerBody,
  DrawerCloseButton,
  Accordion,
  AccordionItem,
  AccordionButton,
  AccordionPanel,
  AccordionIcon,
  Box,
  Heading,
  Text,
  VStack,
} from '@chakra-ui/react';
import { BookOpenIcon } from '@heroicons/react/24/outline';
import { HELP_SECTIONS } from '../../../../utils/planning/helpContent';

/**
 * Lightweight markdown-like formatter for headers, bold, and bullets without external deps.
 */
function MarkdownSnippet({ content }) {
  const lines = (content || '').trim().split('\n');

  return (
    <VStack align="stretch" spacing={2} fontSize="xs" color="#374151" lineHeight="tall">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return null;

        // Heading 3
        if (trimmed.startsWith('### ')) {
          return (
            <Heading key={idx} size="xs" color="#1F2937" mt={2} mb={1}>
              {trimmed.replace(/^###\s+/, '')}
            </Heading>
          );
        }

        // Bullet point
        if (trimmed.startsWith('- ') || trimmed.startsWith('• ') || /^\d+\.\s+/.test(trimmed)) {
          const bulletText = trimmed.replace(/^([-•]|\d+\.)\s+/, '');
          return (
            <Box key={idx} pl={3} borderLeft="2px solid #E5E7EB">
              <FormatBold text={bulletText} />
            </Box>
          );
        }

        // Regular paragraph
        return (
          <Text key={idx}>
            <FormatBold text={trimmed} />
          </Text>
        );
      })}
    </VStack>
  );
}

function FormatBold({ text }) {
  const parts = text.split(/(\*\*.*?\*\*)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith('**') && p.endsWith('**')) {
          return (
            <strong key={i} style={{ color: '#111827', fontWeight: 600 }}>
              {p.slice(2, -2)}
            </strong>
          );
        }
        return p;
      })}
    </>
  );
}

export function HelpDrawer({ isOpen, onClose, initialSectionId = null, currentRoute = '' }) {
  // Determine which accordion index should be open initially
  const defaultIndex = useMemo(() => {
    if (initialSectionId) {
      const idx = HELP_SECTIONS.findIndex((s) => s.id === initialSectionId);
      if (idx >= 0) return [idx];
    }
    if (currentRoute) {
      const idx = HELP_SECTIONS.findIndex((s) => s.routeMatch && s.routeMatch.includes(currentRoute));
      if (idx >= 0) return [idx];
    }
    return [0];
  }, [initialSectionId, currentRoute]);

  return (
    <Drawer isOpen={isOpen} placement="right" onClose={onClose} size="md">
      <DrawerOverlay bg="blackAlpha.400" />
      <DrawerContent>
        <DrawerCloseButton />
        <DrawerHeader borderBottom="1px solid" borderColor="#E2E8F0" pb={3}>
          <Box display="flex" alignItems="center" gap={2}>
            <BookOpenIcon className="h-5 w-5 text-blue-600" />
            <Text fontSize="md" fontWeight="700" color="#1F2937">
              Academic Planning Guide
            </Text>
          </Box>
          <Text fontSize="xs" fontWeight="400" color="#6B7280" mt={0.5}>
            In-app handbook & step-by-step documentation
          </Text>
        </DrawerHeader>

        <DrawerBody p={4}>
          <Accordion allowMultiple defaultIndex={defaultIndex}>
            {HELP_SECTIONS.map((sec) => (
              <AccordionItem key={sec.id} borderBottom="1px solid #E5E7EB">
                <AccordionButton py={3} _hover={{ bg: '#F8FAFC' }}>
                  <Box flex="1" textAlign="left" fontWeight="600" fontSize="sm" color="#1F2937">
                    {sec.title}
                  </Box>
                  <AccordionIcon />
                </AccordionButton>
                <AccordionPanel pb={4} pt={1}>
                  <MarkdownSnippet content={sec.content} />
                </AccordionPanel>
              </AccordionItem>
            ))}
          </Accordion>
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
