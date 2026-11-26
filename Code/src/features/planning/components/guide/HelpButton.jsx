// src/components/planning/guide/HelpButton.jsx
import React from 'react';
import { IconButton, Tooltip, useDisclosure } from '@chakra-ui/react';
import { QuestionMarkCircleIcon } from '@heroicons/react/24/outline';
import { HelpDrawer } from './HelpDrawer';

export function HelpButton({ currentRoute = '' }) {
  const { isOpen, onOpen, onClose } = useDisclosure();

  return (
    <>
      <Tooltip label="Planning Guide & In-app Help" hasArrow fontSize="xs">
        <IconButton
          icon={<QuestionMarkCircleIcon className="h-5 w-5" />}
          variant="outline"
          size="sm"
          borderRadius="8px"
          color="gray.600"
          _hover={{ color: 'blue.600', bg: 'blue.50', borderColor: 'blue.200' }}
          onClick={onOpen}
          aria-label="Planning Help"
        />
      </Tooltip>

      <HelpDrawer
        isOpen={isOpen}
        onClose={onClose}
        currentRoute={currentRoute}
      />
    </>
  );
}
