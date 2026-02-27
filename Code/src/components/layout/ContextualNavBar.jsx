// src/components/layout/ContextualNavBar.jsx
import React, { useMemo } from 'react'
import { Link as RouterLink, useLocation } from 'react-router-dom'
import {
    Box,
    Flex,
    HStack,
    Text,
    Icon,
    useColorModeValue,
    Container,
} from '@chakra-ui/react'
import { NAVIGATION_DATA } from '../../constants/navigation'
import { authService } from '../../services/authService'

const ContextualNavBar = () => {
    const location = useLocation()
    const user = authService.getCurrentUser()
    const role = user?.role

    // Find the active group based on current URL
    const activeGroup = useMemo(() => {
        return NAVIGATION_DATA.find(item => {
            if (item.type === 'group') {
                return item.children.some(child => location.pathname === child.href)
            }
            return false
        })
    }, [location.pathname])

    // Filter children based on user role
    const visibleChildren = useMemo(() => {
        if (!activeGroup || !role) return []
        return activeGroup.children.filter(child => child.roles.includes(role))
    }, [activeGroup, role])

    if (!activeGroup || visibleChildren.length === 0) return null

    return (
        <Container maxW="container.xl" pt={4} px={4}>
            <Flex
                bg={useColorModeValue('white', 'gray.800')}
                boxShadow="sm"
                borderRadius="full"
                px={6}
                py={2}
                align="center"
                justify="center"
                border="1px solid"
                borderColor={useColorModeValue('gray.100', 'gray.700')}
                backdropFilter="blur(8px)"
                bgGradient={useColorModeValue(
                    'linear(to-r, whiteAlpha.900, whiteAlpha.800)',
                    'linear(to-r, gray.800, gray.700)'
                )}
            >
                <HStack spacing={8} overflowX="auto" sx={{ '&::-webkit-scrollbar': { display: 'none' } }}>
                    {visibleChildren.map((child) => {
                        const isActive = location.pathname === child.href
                        return (
                            <Box
                                key={child.name}
                                as={RouterLink}
                                to={child.href}
                                position="relative"
                                py={1}
                                px={2}
                                transition="all 0.2s"
                                _hover={{ transform: 'translateY(-1px)' }}
                            >
                                <HStack spacing={2}>
                                    <Icon
                                        as={child.icon}
                                        boxSize={4}
                                        color={isActive ? 'blue.500' : 'gray.500'}
                                    />
                                    <Text
                                        fontSize="sm"
                                        fontWeight={isActive ? 'bold' : 'medium'}
                                        color={isActive ? 'blue.600' : 'gray.600'}
                                        whiteSpace="nowrap"
                                    >
                                        {child.name}
                                    </Text>
                                </HStack>
                                {isActive && (
                                    <Box
                                        position="absolute"
                                        bottom="-4px"
                                        left="0"
                                        right="0"
                                        height="2px"
                                        bg="blue.500"
                                        borderRadius="full"
                                    />
                                )}
                            </Box>
                        )
                    })}
                </HStack>
            </Flex>
        </Container>
    )
}

export default ContextualNavBar
