// Code/src/components/planning/workflow/ExportMenu.jsx
import React, { useState } from 'react';
import {
  Menu,
  MenuButton,
  MenuList,
  MenuItem,
  Button,
  Icon,
  useToast,
} from '@chakra-ui/react';
import { ArrowDownTrayIcon, ChevronDownIcon, TableCellsIcon } from '@heroicons/react/24/outline';
import { workflowStageService } from '../../../services/planning/workflowStageService';

/**
 * Standard Export Menu component for workflow stages.
 */
export function ExportMenu({ cycleId, stageKey, stageLabel, size = 'sm', isDisabled = false }) {
  const toast = useToast();
  const [isExporting, setIsExporting] = useState(false);

  const handleExportXlsx = () => {
    if (!cycleId || !stageKey) return;
    setIsExporting(true);
    try {
      const url = workflowStageService.exportUrl(cycleId, stageKey);
      window.open(url, '_blank');
      toast({
        title: 'Export Started',
        description: `Generating Excel export for ${stageLabel || stageKey}...`,
        status: 'info',
        duration: 3000,
        isClosable: true,
      });
    } catch (err) {
      toast({
        title: 'Export Failed',
        description: err.message,
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Menu>
      <MenuButton
        as={Button}
        size={size}
        variant="outline"
        leftIcon={<Icon as={ArrowDownTrayIcon} />}
        rightIcon={<Icon as={ChevronDownIcon} />}
        isLoading={isExporting}
        isDisabled={isDisabled}
      >
        Export
      </MenuButton>
      <MenuList borderRadius="12px" boxShadow="lg" py={1}>
        <MenuItem
          icon={<Icon as={TableCellsIcon} color="green.600" boxSize={4} />}
          onClick={handleExportXlsx}
          fontSize="sm"
        >
          Download Excel (.xlsx)
        </MenuItem>
      </MenuList>
    </Menu>
  );
}
