// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

contract BlockAttend {
    address public teacher;
    mapping(address => uint256[]) public attendanceRecords;

    constructor() {
        teacher = msg.sender; 
    }

    function markAttendance(address _student) external {
        require(msg.sender == teacher, "Only teacher can do this");
        attendanceRecords[_student].push(block.timestamp);
    }

    function getAttendanceCount(address _student) external view returns (uint256) {
        return attendanceRecords[_student].length;
    }
}
