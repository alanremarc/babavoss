// Table in use
import { Table, TableCell, TableHead, TableRow } from "voss"

export default function Cuts() {
  return (
    <Table>
      <thead>
        <tr>
          <TableHead>Cut</TableHead>
          <TableHead>Length</TableHead>
          <TableHead>Shots</TableHead>
        </tr>
      </thead>
      <tbody>
        <TableRow>
          <TableCell>Rough</TableCell>
          <TableCell>112 min</TableCell>
          <TableCell>940</TableCell>
        </TableRow>
        <TableRow>
          <TableCell>Fine</TableCell>
          <TableCell>94 min</TableCell>
          <TableCell>871</TableCell>
        </TableRow>
      </tbody>
    </Table>
  )
}
