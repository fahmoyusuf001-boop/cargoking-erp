import { Fragment } from "react";
import { formatMoney } from "@/lib/money";
import type { StatementModel } from "@/lib/statement";

export function StatementSheet({ model }: { model: StatementModel }) {
  return (
    <div className="statement">
      <div style={{ padding: 16 }}>
        <p className="label">CARGOKING EXPRESS LIMITED · DEMO</p>
        <h2>{model.title}</h2>
        <p>{model.clientName}</p>
      </div>
      <table>
        <thead>
          <tr>{model.columns.map((column) => <th key={column}>{column}</th>)}</tr>
        </thead>
        <tbody>
          {model.lines.map((line) => (
            <Fragment key={line.blNumber}>
              <tr>
                <td>{line.consignee}</td>
                <td>{line.entryNumber}</td>
                <td>{line.blNumber}</td>
                <td>{line.description}</td>
                <td>{line.containerQty}</td>
                <td className="num">{line.amount == null ? "" : formatMoney(line.amount).replace("KES ", "")}</td>
              </tr>
              {line.subrows.map((sub, index) => {
                const note = sub.amount == null && /ton|pcs|pkg/i.test(sub.label);
                return (
                  <tr key={`${line.blNumber}-${index}`} className="sub">
                    <td></td><td></td><td></td>
                    <td>{note ? sub.label : ""}</td>
                    <td>{note ? "" : sub.label}</td>
                    <td className="num">{sub.amount == null ? "" : formatMoney(sub.amount).replace("KES ", "")}</td>
                  </tr>
                );
              })}
            </Fragment>
          ))}
          <tr className="total">
            <td></td><td></td><td></td><td></td>
            <td>TOTAL WILL BE</td>
            <td className="num">{formatMoney(model.total).replace("KES ", "")}</td>
          </tr>
          {model.payments.map((payment) => (
            <tr key={payment.label}>
              <td></td><td></td><td></td><td></td>
              <td>{payment.label}</td>
              <td className="num">{formatMoney(payment.amount).replace("KES ", "")}</td>
            </tr>
          ))}
          {model.balance != null ? (
            <tr>
              <td></td><td></td><td></td><td></td>
              <td>BALANCE</td>
              <td className="num">{formatMoney(model.balance).replace("KES ", "")}</td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
